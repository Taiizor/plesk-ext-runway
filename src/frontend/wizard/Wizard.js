// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Form, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { formErrors } from '../lib/api';
import { advancedTarget } from '../lib/actions';
import { isObject } from '../lib/format';
import { useRouter } from '../lib/router';
import { usePageTitle } from '../lib/usePageTitle';
import { useLeaveGuard } from '../lib/useLeaveGuard';
import { useNotify } from '../lib/useNotify';
import { URL_PARAMS, useUrlState } from '../lib/useUrlState';
import {
    answersChanged, changeValues, draftOf, errorSteps, openingStep, reachableSteps, stepOfField, stepPlace, STEPS, validate, wizardModel, wizardRequests,
} from '../lib/wizard';
import { useAnnounce } from '../ui/announcer';
import { nestErrors } from '../ui/drawerParts';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import JobDrawer from '../ui/JobDrawer';
import Stepper from '../ui/Stepper';
import { useNarrow } from '../ui/useNarrow';
import InstallDrawer from '../toolchains/InstallDrawer';
import StepCode from './StepCode';
import StepDomain from './StepDomain';
import StepReview from './StepReview';
import StepRun from './StepRun';
import StepRuntime from './StepRuntime';
import { draftStart, forgetDraft, wizardDraftKey, writeStored } from './draft';
import { ERROR_TEXT, QUESTION_TEXT, REASON_TEXT, SOURCE_TEXT, STEP_TEXT } from './texts';
import { useWizardInstall } from './useWizardInstall';
import WizardBar from './WizardBar';
import WizardNotices from './WizardNotices';

const ignoreSubmit = () => null;
const text = value => (value === null || value === undefined ? '' : String(value));
/** What takes the wizard away while the application page stays (the mode, a tab of the console): leaving then asks. */
const PAGE_PARAMS = { add: [], domain: ['view', 'tab'] };
/** The widths below which the step list folds into one line, and the bar stacks its buttons (section 9.2). */
export const STEPPER_FOLD = '(max-width: 991px)';
export const BAR_STACK = '(max-width: 559px)';

/** The text of a client-side check (validate() of lib/wizard.js). */
const errorMessage = (translate, error) => translate(ERROR_TEXT[error.id] || 'Common.fixErrors', error.params && error.params.max ? { max: String(error.params.max) } : {});

/**
 * The "Add application" wizard (docs/UI-REDESIGN.md section 4): a page, not a drawer, on /add
 * (AddApplication.js) and on the application page of a domain without an application
 * (app/AppPage.js, `place` "domain"). Five steps (Domain only where no domain was given; Run not
 * for the sample) driven by the pure model of lib/wizard.js; the step is the `step` of the address
 * (it replaces the entry), and the step list is ui/Stepper.js.
 *
 * - Nothing is saved before the last step. The answers live in this component and are mirrored to
 *   sessionStorage (`runway.<userKey>.wizard.<site id>`, with the steps answered), so that a reload
 *   or an installation loses nothing; a draft is checked again against the plan and the toolchains
 *   and says "Your earlier answers were restored."; it goes on finish, on "Cancel" and when the
 *   user leaves without saving. Leaving with typed answers asks first (the leave guard).
 * - The preflight speaks on the first step (the application limit; no runtime ready), never as an
 *   error of the last one. Continue is never disabled: a step that cannot go on says why next to it
 *   and shows its field errors; client checks also show when a field is left.
 * - The last step sends the requests of wizardRequests() in order; field errors of the server open
 *   the first step that holds one (marked in the step list) and focus the first field. The page
 *   then goes where `onFinished({siteId, action, result, job, fetchError})` takes it.
 * - The focus goes to the step's heading on every step change, and the page title names the step;
 *   where no Domain step shows, the top row names the domain being set up.
 * - "Configure manually" (`onManual(target)`: the manual form of the console's Settings tab) and "Cancel"
 *   (back to the home).
 */
const Wizard = ({
    api, context, app = null, appState = null, place = 'add', chooseDomain = false, domains = null, chosenDomain = null, onChooseDomain = null,
    onFinished, onManual, onReloadApp,
}) => {
    const translate = useTranslate();
    const router = useRouter();
    const notify = useNotify();
    const announce = useAnnounce();
    const [url, setUrl] = useUrlState(place === 'domain' ? URL_PARAMS.domain : URL_PARAMS.add);
    const folded = useNarrow(STEPPER_FOLD);
    const stacked = useNarrow(BAR_STACK);
    const userKey = typeof context.userKey === 'string' ? context.userKey : null;
    const isAdmin = Boolean(context.isAdmin || (app && app.isAdmin));
    const ready = Boolean(app && isObject(app.domain) && !app.configured);
    const siteId = ready ? app.domain.id : null;
    const draftKey = wizardDraftKey(userKey, siteId);

    // The answers of the chosen domain (a draft or the defaults), set up as soon as its answer is there.
    const [state, setState] = useState({ siteId: null, values: null, visited: [], restored: false });
    if (ready && String(state.siteId) !== String(siteId)) {
        const start = draftStart(context, app, draftKey);
        setState({ siteId, ...start });
    }
    const values = ready && String(state.siteId) === String(siteId) ? state.values : null;
    const visited = values ? state.visited : [];
    const [touched, setTouched] = useState([]);
    const [attempted, setAttempted] = useState([]);
    // Every Continue that could not go on: each one brings a new errors object (the focus goes to the first field with an error again).
    const [attempts, setAttempts] = useState(0);
    const [serverErrors, setServerErrors] = useState(null);
    const [requestError, setRequestError] = useState(null);
    const [busy, setBusy] = useState(null);
    const [draftShown, setDraftShown] = useState(true);
    const finished = useRef(false);
    const content = useRef(null);
    const heading = useRef(null);
    const errorBox = useRef({ key: null, value: {} });

    const model = values ? wizardModel(context, app, values, { chooseDomain, fieldErrors: serverErrors }) : null;
    const shownSteps = model ? model.steps.map(step => step.id) : STEPS.filter(step => step !== 'domain' || chooseDomain);
    const step = model ? openingStep(model, visited, url.step) : (chooseDomain ? 'domain' : null);
    const where = model ? stepPlace(model, step) : { index: 0, total: shownSteps.length, previous: null, next: shownSteps[1] || null };
    // On /add the answer of a chosen domain (preselected, or remembered across a reload) is still on
    // its way: the Domain step shows in the meantime, but the step of the address is not judged yet.
    const domainLoading = !model && chooseDomain && Boolean(chosenDomain);

    // A step of the address that is not reachable yet (a deep link, a draft that lost an answer) is
    // corrected to the step that shows; without one the address stays as it is until the user moves.
    useEffect(() => {
        if (step && url.step && url.step !== step && !domainLoading && (model || chooseDomain)) {
            setUrl({ step }, { history: 'replace' });
        }
    }, [step, url.step, domainLoading]); // eslint-disable-line react-hooks/exhaustive-deps

    // The focus goes to the heading of the step on every step change (not on the first paint of the
    // page, nor when the step of the address shows once the chosen domain's answer arrived).
    const shownStep = useRef(domainLoading ? null : step);
    useEffect(() => {
        if (domainLoading) {
            return;
        }
        if (shownStep.current !== null && shownStep.current !== step && heading.current) {
            heading.current.focus();
        }
        shownStep.current = step;
    }, [step, domainLoading]);

    const title = step ? translate('Wizard.pageTitle', { step: translate(STEP_TEXT[step]) }) : translate('AddApplication.title');
    usePageTitle(title);

    // Typed answers: leaving asks; the draft follows them in the browser's session.
    const dirty = Boolean(values) && answersChanged(context, app, values) && !finished.current;
    const forget = () => forgetDraft(userKey, siteId);
    useLeaveGuard(dirty && !busy, { params: PAGE_PARAMS[place] || PAGE_PARAMS.add, onLeave: forget });
    useEffect(() => {
        if (!values || finished.current) {
            return;
        }
        writeStored(draftKey, dirty || visited.length ? JSON.stringify(draftOf(values, visited)) : null);
    }, [values, visited]); // eslint-disable-line react-hooks/exhaustive-deps

    // "Install" next to a runtime (administrators): the drawer and the job in place; the end of the
    // job reads the domain's answer again, and a runtime installed from here is chosen.
    const install = useWizardInstall({
        api,
        enabled: isAdmin,
        runtimes: Array.isArray(context.runtimes) ? context.runtimes : [],
        toolchains: app && isObject(app.toolchains) ? app.toolchains : null,
        params: place === 'domain' ? URL_PARAMS.domain : URL_PARAMS.add,
        onFinished: (job, key) => {
            Promise.resolve(onReloadApp ? onReloadApp() : null).then(fresh => {
                if (!key || !job || job.state !== 'succeeded' || !isObject(fresh)) {
                    return;
                }
                setState(prev => {
                    if (!prev.values) {
                        return prev;
                    }
                    const option = wizardModel(context, fresh, prev.values, { chooseDomain }).runtimeCards.filter(card => card.key === key)[0];
                    return option && option.available ? { ...prev, values: changeValues(context, fresh, prev.values, 'runtime', key) } : prev;
                });
            });
        },
    });

    // The sticky bar never covers the field that has the focus (section 9.2, WCAG 2.4.11): while the
    // wizard shows, the page scrolls with a padding of the bar's height.
    useEffect(() => {
        const root = typeof document === 'undefined' ? null : (document.scrollingElement || document.documentElement);
        const node = content.current ? content.current.querySelector('[data-rw-wizard-bar]') : null;
        if (!root || !root.style || !node) {
            return undefined;
        }
        const before = root.style.scrollPaddingBlockEnd;
        root.style.scrollPaddingBlockEnd = `${node.offsetHeight + 8}px`;
        return () => {
            root.style.scrollPaddingBlockEnd = before;
        };
    }, [step, stacked]);

    if (!step) {
        return null;
    }

    const goTo = next => {
        setUrl({ step: next }, { history: 'replace' });
    };
    const change = (name, value) => {
        if (!values || busy) {
            return;
        }
        setState(prev => ({ ...prev, values: changeValues(context, app, prev.values, name, value) }));
        if (serverErrors && Object.prototype.hasOwnProperty.call(serverErrors, name)) {
            const rest = { ...serverErrors };
            delete rest[name];
            setServerErrors(Object.keys(rest).length ? rest : null);
        }
    };
    const leaveField = event => {
        const target = event && event.target;
        const name = target && typeof target.getAttribute === 'function' ? target.getAttribute('name') : null;
        if (name && touched.indexOf(name) === -1) {
            setTouched(touched.concat(name));
        }
    };

    // The errors under the fields: client checks of fields that were left or of a step that was tried,
    // and the server's own. The object is a new one only for a new attempt or a new failure: the library
    // Form then puts the focus on the first field with an error (never while the user types).
    const clientErrors = values ? validate(context, app, values) : {};
    const flat = {};
    Object.keys(clientErrors).forEach(field => {
        if (touched.indexOf(field) !== -1 || attempted.indexOf(stepOfField(field)) !== -1) {
            flat[field] = { client: errorMessage(translate, clientErrors[field]) };
        }
    });
    const server = formErrors(serverErrors ? { fieldErrors: serverErrors } : null);
    Object.keys(server).forEach(field => {
        flat[field] = { ...(flat[field] || {}), ...server[field] };
    });
    const boxKey = `${attempts}|${attempted.join(',')}|${serverErrors ? Object.keys(serverErrors).join(',') : ''}|${step}`;
    if (errorBox.current.key !== boxKey) {
        errorBox.current = { key: boxKey, value: nestErrors(flat) };
    } else {
        const box = errorBox.current.value;
        Object.keys(box).forEach(name => {
            delete box[name];
        });
        Object.assign(box, nestErrors(flat));
    }
    const fieldErrors = errorBox.current.value;

    let reason = null;
    if (step === 'domain' && !values) {
        reason = chosenDomain ? 'loading' : 'chooseDomain';
    } else if (model && model.canContinue[step] && !model.canContinue[step].ok) {
        reason = model.canContinue[step].reason;
    }
    const reasonShown = reason && (attempted.indexOf(step) !== -1 || reason === 'loading');
    const proceed = () => {
        if (reason) {
            setAttempted(attempted.indexOf(step) === -1 ? attempted.concat(step) : attempted.slice());
            setAttempts(attempts + 1);
            if (announce) {
                announce(translate(REASON_TEXT[reason] || 'Common.fixErrors'));
            }
            if (reason !== 'fixErrors' && content.current) {
                // A choice is missing: the focus goes to the group that asks for it.
                const first = content.current.querySelector('input[type="radio"]:checked') || content.current.querySelector('input[type="radio"]')
                    || content.current.querySelector('.rw-wizard__form input:not([type="hidden"])');
                if (first) {
                    first.focus();
                }
            }
            return;
        }
        setState(prev => ({ ...prev, visited: prev.visited.indexOf(step) === -1 ? prev.visited.concat(step) : prev.visited }));
        if (where.next) {
            goTo(where.next);
        }
    };

    const submit = action => {
        if (!values || busy || finished.current) {
            return;
        }
        const requests = wizardRequests(values, action, { defer: Boolean(context.saveModel) });
        setBusy(action);
        setRequestError(null);
        const done = (result, job, fetchError, fetched) => {
            finished.current = true;
            forget();
            if (result && result.message) {
                notify(result.buildError ? 'warning' : 'success', result.message);
            }
            if (fetched && fetched.message) {
                notify('info', fetched.message);
            }
            // A save or a sample that started a build names it ("build": the sample answers no job of its own).
            const built = Boolean((result && result.build) || (fetched && fetched.job));
            onFinished({ siteId, action, values, result, job: job || null, built, fetchError: fetchError || null, source: values.source });
        };
        api.post(requests[0].endpoint, requests[0].body).then(result => {
            const second = requests[1];
            if (!second) {
                done(result, result && result.job, null, null);
                return;
            }
            api.post(second.endpoint, second.body).then(
                fetched => done(result, fetched && fetched.job, null, fetched),
                fetchError => done(result, null, fetchError, null),
            );
        }, error => {
            setBusy(null);
            if (error && error.fieldErrors && Object.keys(error.fieldErrors).length) {
                setServerErrors(error.fieldErrors);
                const first = errorSteps(error.fieldErrors).filter(id => shownSteps.indexOf(id) !== -1)[0];
                if (first && first !== step) {
                    goTo(first);
                }
                if (first === 'review' || !first) {
                    setRequestError(error);
                }
            } else {
                setRequestError(error);
            }
        });
    };

    const domainName = ready ? text(app.domain.displayName || app.domain.name) : '';
    const reachable = model ? reachableSteps(model, visited, step) : [];
    const stepper = (
        <Stepper
            label={translate('Wizard.steps')}
            current={step}
            collapsed={folded}
            position={(
                <span>
                    <Translate content="Wizard.stepOf" params={{ step: String(where.index + 1), total: String(where.total) }} />
                    <span aria-hidden="true">{' \u00b7 '}</span>
                    <Translate content={STEP_TEXT[step]} />
                </span>
            )}
            onSelect={goTo}
            steps={shownSteps.map(id => {
                const item = model ? model.steps.filter(entry => entry.id === id)[0] : null;
                let summary = null;
                if (id === 'domain' && domainName) {
                    summary = <bdi>{domainName}</bdi>;
                } else if (id === 'code' && values && visited.indexOf('code') !== -1) {
                    summary = <Translate content={SOURCE_TEXT[values.source].title} />;
                }
                return {
                    id,
                    title: <Translate content={STEP_TEXT[id]} />,
                    summary,
                    done: Boolean(item && item.done && visited.indexOf(id) !== -1),
                    errors: Boolean(item && item.errors && (serverErrors || attempted.indexOf(id) !== -1)),
                    reachable: reachable.indexOf(id) !== -1,
                };
            })}
        />
    );

    let body = null;
    if (step === 'domain') {
        body = (
            <div className="rw-stack" data-rw-wizard-step="domain">
                <StepDomain options={domains || []} isAdmin={isAdmin} onChoose={id => (onChooseDomain ? onChooseDomain(id) : null)} />
                {appState && appState.loading && chosenDomain ? <p className="rw-secondary" data-rw-wizard-loading=""><Translate content="Common.loading" /></p> : null}
                {appState && appState.error && chosenDomain ? (
                    <InlineNotice intent="danger" title={<Translate content="Common.partLoadFailed" />} error={appState.error} onRetry={appState.reload} />
                ) : null}
            </div>
        );
    } else if (step === 'code') {
        body = <StepCode values={values} model={model} app={app} api={api} siteId={siteId} runtimes={context.runtimes || []} onChange={change} />;
    } else if (step === 'runtime') {
        body = (
            <StepRuntime
                values={values}
                model={model}
                app={app}
                context={context}
                isAdmin={isAdmin}
                installBusy={install.adminJob.busy ? <Translate content="Toolchains.jobBusy" /> : null}
                onInstall={isAdmin ? install.open : null}
                onChange={change}
            />
        );
    } else if (step === 'run') {
        body = <StepRun values={values} model={model} app={app} errors={fieldErrors} onChange={change} />;
    } else if (step === 'review') {
        body = <StepReview values={values} model={model} app={app} context={context} domainName={domainName} steps={shownSteps} onStep={goTo} />;
    }

    const preflight = model && where.index === 0 ? model.preflight : null;
    const back = where.previous ? (
        <Button className="rw-target" ghost={stacked} icon={icon('back')} onClick={() => goTo(where.previous)} disabled={Boolean(busy)} data-rw-action="wizard-back">
            <Translate content="Ui.back" />
        </Button>
    ) : null;
    return (
        <div className="rw-wizard" data-rw-wizard={place} data-rw-wizard-current={step}>
            <div className="rw-wizard__top">
                {/* The domain being set up, where no Domain step names it (/add?site_id=, in place on /domain). */}
                {domainName && shownSteps.indexOf('domain') === -1 ? (
                    <p className="rw-wizard__domain" data-rw-wizard-site="">
                        <span className="rw-wizard__domain-label"><Translate content={STEP_TEXT.domain} /></span>
                        {' '}
                        <bdi className="rw-wizard__domain-name">{domainName}</bdi>
                    </p>
                ) : null}
                {ready ? (
                    <Button ghost className="rw-target" icon={icon('settings')} onClick={() => onManual(advancedTarget('source', { siteId }))} data-rw-action="configure-manually">
                        <Translate content="Wizard.manual" />
                    </Button>
                ) : null}
                <Button
                    ghost
                    className="rw-target"
                    onClick={() => {
                        if (router && router.go('/overview')) {
                            forget();
                        }
                    }}
                    data-rw-action="wizard-cancel"
                >
                    <Translate content="Common.cancel" />
                </Button>
            </div>
            <WizardNotices
                restored={Boolean(state.restored && draftShown && values)}
                onCloseRestored={() => setDraftShown(false)}
                preflight={preflight}
                isAdmin={isAdmin}
                error={requestError}
            />
            <div className={folded ? 'rw-wizard__layout rw-wizard__layout--folded' : 'rw-wizard__layout'}>
                {stepper}
                <div className="rw-wizard__main" ref={content} onBlur={leaveField}>
                    {stacked && back ? <div className="rw-wizard__back">{back}</div> : null}
                    <div className="rw-wizard__head">
                        {!folded ? (
                            <span className="rw-wizard__count">
                                <Translate content="Wizard.stepOf" params={{ step: String(where.index + 1), total: String(where.total) }} />
                            </span>
                        ) : null}
                        <h2 className="rw-wizard__question" tabIndex={-1} ref={heading} data-rw-wizard-question="">
                            <Translate content={QUESTION_TEXT[step]} />
                        </h2>
                    </div>
                    <Form
                        values={step === 'domain' ? { domain: chosenDomain ? String(chosenDomain) : '' } : values || {}}
                        errors={fieldErrors}
                        onFieldChange={step === 'domain' ? () => null : change}
                        onSubmit={ignoreSubmit}
                        submitButton={false}
                        applyButton={false}
                        cancelButton={false}
                        vertical
                        className="rw-wizard__form"
                        footerClassName="rw-wizard__form-footer"
                    >
                        {body}
                    </Form>
                    <WizardBar
                        step={step}
                        actions={step === 'review' && model ? model.review.actions : null}
                        back={stacked ? null : back}
                        stacked={stacked}
                        reason={reasonShown ? reason : null}
                        busy={busy}
                        onContinue={proceed}
                        onSubmit={submit}
                    />
                </div>
            </div>
            {isAdmin ? (
                <InstallDrawer
                    isOpen={install.runtime !== null}
                    preset={install.runtime}
                    rows={install.rows}
                    versions={install.versions}
                    jobBusy={install.adminJob.busy}
                    onLoadVersions={install.loadVersions}
                    onInstall={install.install}
                    onOpenJob={install.adminJob.openDrawer}
                    onClose={install.close}
                />
            ) : null}
            {isAdmin ? <JobDrawer isOpen={install.adminJob.open} job={install.adminJob.job} log={install.adminJob.log} onClose={install.adminJob.closeDrawer} /> : null}
        </div>
    );
};

Wizard.propTypes = {
    api: PropTypes.object.isRequired,
    context: PropTypes.object.isRequired,
    app: PropTypes.object,
    appState: PropTypes.shape({ loading: PropTypes.bool, error: PropTypes.object, reload: PropTypes.func }),
    place: PropTypes.oneOf(['add', 'domain']),
    chooseDomain: PropTypes.bool,
    domains: PropTypes.array,
    chosenDomain: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    onChooseDomain: PropTypes.func,
    onFinished: PropTypes.func.isRequired,
    onManual: PropTypes.func.isRequired,
    onReloadApp: PropTypes.func,
};

export default Wizard;
