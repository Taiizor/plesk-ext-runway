// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, Fragment, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Icon, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { dateTime, duration, number } from '../lib/fmt';
import { isObject, isolate, jobTitle } from '../lib/format';
import { cardById } from '../lib/cards';
import CodeText, { CopyButton } from '../ui/CodeText';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';
import KeyValueList from '../ui/KeyValueList';
import LogViewer from '../ui/LogViewer';
import { elapsedSeconds, ELAPSED_TICK_MS } from '../ui/ProgressDrawer';
import StatusBadge from '../ui/StatusBadge';
import Time from '../ui/Time';
import { useUid } from '../ui/uid';
import { badgeWords, causeSentence } from './causes';
import HeroActions from './HeroActions';
import { appRuntimeLabel, shortAddress, siteAddress } from './labels';
import { LINK_TEXT, NEXT_TEXT, VALUE_TEXT } from './texts';

// Phases of a zero-downtime switch (helper job status "phase").
// i18n-keys: Domain.status.switchPhase.prepare Domain.status.switchPhase.starting Domain.status.switchPhase.waiting
// i18n-keys: Domain.status.switchPhase.switching Domain.status.switchPhase.draining Domain.status.switchPhase.stopping
const PHASES = ['prepare', 'starting', 'waiting', 'switching', 'draining', 'stopping'];

const statusOf = (status, data) => (isObject(status) ? status : (isObject(data) && isObject(data.status) ? data.status : {}));

/** "Elapsed time: 2 min 10 s" of a running deployment, ticking (section 6.4: inline in the header). */
const Elapsed = ({ job }) => {
    const translate = useTranslate();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
        return () => clearInterval(timer);
    }, []);
    const seconds = elapsedSeconds(job, now);
    const phase = job && PHASES.indexOf(job.phase) !== -1 ? <Translate content={`Domain.status.switchPhase.${job.phase}`} /> : null;
    if (seconds === null && !phase) {
        return null;
    }
    return (
        <div className="rw-hero__progress rw-secondary" data-rw-elapsed="">
            {phase ? <span>{phase}</span> : null}
            {seconds !== null ? <span>{translate('Task.progress.elapsed', { time: isolate(duration(seconds)) })}</span> : null}
        </div>
    );
};

Elapsed.propTypes = {
    job: PropTypes.object,
};

/**
 * "Started 14 minutes ago · Last deployment 35 minutes ago": a label and its time, each its own
 * element. The label of the relative time is a word that the relative time can follow in every
 * language ("Gestartet vor 14 Minuten"), never a preposition ("Running since") that it cannot.
 */
const TimeFacts = ({ describe, status }) => {
    const service = isObject(status.service) ? status.service : {};
    const deploy = isObject(status.deploy) ? status.deploy : null;
    const started = describe.state === 'running' ? (service.started_iso || null) : null;
    const lastDeploy = deploy && (deploy.state === 'succeeded' || deploy.state === 'failed') ? (deploy.finished_at || null) : null;
    if (!started && !lastDeploy) {
        return null;
    }
    return (
        <div className="rw-hero__facts rw-secondary">
            {started ? (
                <span className="rw-hero__fact" data-rw-fact="started">
                    <span><Translate content="App.hero.started" /></span>
                    <Time value={started} mode="relative" />
                </span>
            ) : null}
            {lastDeploy ? (
                <span className="rw-hero__fact" data-rw-fact="last-deploy">
                    <span><Translate content="App.hero.lastDeploy" /></span>
                    <Time value={lastDeploy} />
                </span>
            ) : null}
        </div>
    );
};

TimeFacts.propTypes = {
    describe: PropTypes.object.isRequired,
    status: PropTypes.object.isRequired,
};

/** The facts of "Technical details" (section 5.1): the raw states, the exact times, the helper's English. */
export const technicalItems = (translate, describe, status, data) => {
    const service = isObject(status.service) ? status.service : {};
    const deploy = isObject(status.deploy) ? status.deploy : null;
    const config = isObject(data.config) ? data.config : {};
    const code = text => (text ? <CodeText>{String(text)}</CodeText> : null);
    let endpoint = null;
    if (describe.worker) {
        endpoint = <Translate content="Domain.status.endpointWorker" />;
    } else if (status.socket) {
        endpoint = code(status.socket);
    } else if (status.port || config.port) {
        endpoint = code(`127.0.0.1:${status.port || config.port}`);
    }
    // A state this version does not know stays the helper's word, as "Last deployment" shows it.
    const job = deploy && deploy.state && deploy.state !== 'none' ? (
        <span className="rw-stack rw-stack--tight">
            <span>{jobTitle(translate, deploy)}</span>
            <span>{Object.prototype.hasOwnProperty.call(VALUE_TEXT.job, deploy.state) ? <Translate content={VALUE_TEXT.job[deploy.state]} /> : <CodeText>{String(deploy.state)}</CodeText>}</span>
            {deploy.finished_at ? <Time value={deploy.finished_at} mode="absolute" /> : null}
            {deploy.message ? <CodeText block>{String(deploy.message)}</CodeText> : null}
        </span>
    ) : null;
    return [
        {
            key: 'service',
            label: <Translate content="Domain.status.service" />,
            // The raw systemd words, and the result of a failed unit (section 5.2: the raw value goes here).
            value: service.active_state ? code([
                `${service.active_state}${service.sub_state ? ` (${service.sub_state})` : ''}`,
                describe.state === 'failed' && service.result ? `result=${service.result}` : null,
            ].filter(Boolean).join(', ')) : null,
        },
        service.main_pid ? { key: 'pid', label: <Translate content="Domain.status.pid" />, value: code(String(service.main_pid)) } : null,
        service.started_iso ? { key: 'started', label: <Translate content="Domain.status.started" />, value: <Time value={service.started_iso} mode="absolute" /> } : null,
        { key: 'restarts', label: <Translate content="Domain.status.restarts" />, value: number(service.restarts || 0) },
        { key: 'endpoint', label: <Translate content="Domain.status.endpoint" />, value: endpoint },
        !describe.worker && status.listener && status.listener !== 'ok' && status.listener_detail
            ? { key: 'listener', label: <Translate content="Domain.status.listener" />, value: code(status.listener_detail) } : null,
        !describe.worker && status.health_detail && status.health && status.health !== 'unknown'
            ? { key: 'health', label: <Translate content="Domain.status.health" />, value: code(status.health_detail) } : null,
        job ? { key: 'deploy', label: <Translate content="Domain.status.deploy" />, value: job } : null,
        status.tampered_detail ? { key: 'tampered', label: <Translate content="State.tampered" />, value: code(status.tampered_detail) } : null,
    ].filter(Boolean);
};

/**
 * The cause sentences of the hero (section 5.2), with the administrator's link of a cause and, for a
 * customer whose cause only the administrator can fix, the generic line and "Copy details". Also
 * the failure block of the console's Overview tab (app/console/FailureBanner.js).
 */
export const CauseList = ({ describe, data, runtimes = [], copyText = '', onCauseLink = null }) => {
    const translate = useTranslate();
    const customer = !describe.isAdmin;
    const toolchains = isObject(data.toolchains) ? data.toolchains : null;
    const linkOf = cause => {
        if (customer || !cause.link || !onCauseLink) {
            return null;
        }
        let label = null;
        if (cause.link.card && !cause.link.page) {
            const card = cardById(cause.link.card);
            label = card ? <Translate content={card.title} /> : null;
        } else if (cause.link.page) {
            label = <Translate content={LINK_TEXT[cause.link.page] || LINK_TEXT.server} />;
        }
        return label ? (
            <Button ghost className="rw-target" icon={icon('forward')} onClick={() => onCauseLink(cause.link)} data-rw-action={`fix-${cause.id}`}>
                {label}
            </Button>
        ) : null;
    };
    return (
        <Fragment>
            {describe.causes.length ? (
                <ul className="rw-hero__causes" data-rw-causes="">
                    {describe.causes.map(cause => {
                        const sentence = causeSentence(cause, { translate, runtimes, toolchains });
                        const link = linkOf(cause);
                        return (
                            <li key={cause.id} className="rw-hero__cause" data-rw-cause={cause.id}>
                                <span><Translate content={sentence.content} params={sentence.params} /></span>
                                {cause.id === 'tampered' && cause.params && cause.params.detail ? <CodeText>{String(cause.params.detail)}</CodeText> : null}
                                {link}
                            </li>
                        );
                    })}
                </ul>
            ) : null}
            {customer && describe.adminOnly ? (
                <div className="rw-hero__admin" data-rw-admin-only="">
                    <span><Translate content="Ui.adminMustFix" /></span>
                    <CopyButton text={copyText} label={<Translate content="Ui.copyDetails" />} />
                </div>
            ) : null}
        </Fragment>
    );
};

CauseList.propTypes = {
    describe: PropTypes.object.isRequired,
    data: PropTypes.object.isRequired,
    runtimes: PropTypes.array,
    copyText: PropTypes.string,
    onCauseLink: PropTypes.func,
};

/**
 * The status hero of the application page (docs/UI-REDESIGN.md sections 2.4, 5.1 to 5.3): one
 * state with its health in one badge, the site and the runtime, "Started" and "Last
 * deployment", the cause when something is wrong (with the administrator's link, or for a customer
 * the generic line and "Copy details"), the last log lines of a failed application, the next step,
 * the actions, a refresh that failed, and "Technical details". Everything comes from the
 * description of lib/appStatus.js and the actions of lib/actions.js; the texts from app/texts.js.
 *
 * `compact`: the header of the Advanced mode (section 2.5, app/AppHeader.js): the same strip without
 * the next step, the last log lines and the technical details; `showCauses` false leaves the causes
 * to the failure block of the console's Overview tab (app/console/FailureBanner.js); `extra` ends the
 * row of the site and the runtime (the header's "How deployment works"). `showActions`: false where the actions stand in
 * the sticky bar of a narrow screen instead. The hero is no live region: a change of the state is
 * said once by the page (app/AppPage.js).
 */
const StatusHero = ({
    describe, actions, data, status = null, runtimes = [], compact = false, logTail = null, busy = null, showActions = true,
    copyText = '', statusError = null, statusUpdatedAt = null, onRetry = null, onAction, onNextStep = null, onCauseLink = null,
    detailsOpen = false, onDetails = null, showCauses = true, extra = null,
}) => {
    const translate = useTranslate();
    const titleId = useUid('hero');
    const current = statusOf(status, data);
    const words = badgeWords(describe);
    const address = siteAddress(data);
    // An application that is not set up has no runtime yet (its data are the defaults of a new one).
    const runtime = describe.state === 'notConfigured' ? null : appRuntimeLabel(translate, data, runtimes);
    const deploy = isObject(current.deploy) ? current.deploy : null;
    const customer = !describe.isAdmin;
    const next = describe.nextStep;
    // A customer never gets an instruction only the administrator can follow (section 5.2).
    const showNext = !compact && next && !(customer && next.fixableBy === 'admin');
    let nextText = null;
    if (showNext && next.id === 'card') {
        const nextCard = cardById(next.card);
        nextText = nextCard && nextCard.benefit ? <Translate content={nextCard.benefit} /> : null;
    } else if (showNext && NEXT_TEXT[next.id]) {
        nextText = <Translate content={NEXT_TEXT[next.id]} />;
    }
    const classes = ['rw-hero', compact ? 'rw-hero--compact' : '', `rw-hero--${describe.intent}`].filter(Boolean).join(' ');
    return (
        <section className={classes} aria-labelledby={titleId} data-rw-hero={compact ? 'compact' : 'simple'} data-rw-app-state={describe.state}>
            <h2 className="rw-visually-hidden" id={titleId}><Translate content="Domain.status.title" /></h2>
            <div className="rw-hero__head">
                <div className="rw-hero__badge" data-rw-badge={describe.health ? `${describe.state}-${describe.health}` : describe.state}>
                    <StatusBadge intent={describe.intent} progress={describe.progress}>
                        <span className="rw-hero__state"><Translate content={words.state} /></span>
                        {/* Two words in two elements; the separator is the layout's, a space keeps them apart when read. */}
                        {words.health ? ' ' : null}
                        {words.health ? <span className="rw-hero__sep" aria-hidden="true">{'\u00b7'}</span> : null}
                        {words.health ? ' ' : null}
                        {words.health ? <span className="rw-hero__health"><Translate content={words.health} /></span> : null}
                    </StatusBadge>
                </div>
                <div className="rw-hero__meta">
                    {address && !describe.worker && describe.state !== 'notConfigured' ? (
                        <a className="rw-hero__site" href={address} target="_blank" rel="noopener noreferrer" data-rw-action="open-site-link">
                            <bdi dir="ltr">{shortAddress(address)}</bdi>
                            <Icon name={icon('external')} size="12" aria-hidden="true" />
                        </a>
                    ) : null}
                    {runtime ? <span className="rw-hero__runtime">{runtime}</span> : null}
                    {extra}
                </div>
            </div>
            {describe.state === 'deploying' && deploy ? <Elapsed job={deploy} /> : <TimeFacts describe={describe} status={current} />}
            {showCauses ? <CauseList describe={describe} data={data} runtimes={runtimes} copyText={copyText} onCauseLink={onCauseLink} /> : null}
            {!compact && logTail && typeof logTail.text === 'string' ? (
                <div className="rw-hero__log" data-rw-log-tail="">
                    <div className="rw-hero__label"><Translate content="App.hero.lastLog" /></div>
                    <LogViewer text={logTail.text} height="sm" label={<Translate content="App.hero.lastLog" />} />
                </div>
            ) : null}
            {nextText ? (
                <div className="rw-hero__next" data-rw-next={next.id === 'card' ? `card-${next.card}` : next.id}>
                    <div className="rw-hero__label"><Translate content="Ui.nextStep" /></div>
                    <div className="rw-hero__next-row">
                        <p className="rw-hero__next-text">{nextText}</p>
                        {next.card && onNextStep ? (
                            <Button className="rw-target" onClick={() => onNextStep(next)} data-rw-action="next-step" data-rw-card={next.card}>
                                <Translate content={next.id === 'card' ? 'Overview.setUp' : 'Ui.open'} />
                            </Button>
                        ) : null}
                    </div>
                </div>
            ) : null}
            {showActions ? <HeroActions actions={actions} onAction={onAction} busy={busy} copyText={copyText} /> : null}
            {statusError ? (
                <InlineNotice intent="warning" title={<Translate content="Domain.status.refreshFailed" />} onRetry={onRetry}>
                    {statusUpdatedAt ? <Translate content="Domain.status.lastUpdated" params={{ time: isolate(dateTime(statusUpdatedAt, { seconds: true })) }} /> : null}
                </InlineNotice>
            ) : null}
            {!compact && describe.state !== 'notConfigured' ? (
                <details className="rw-details rw-hero__details" open={detailsOpen} onToggle={event => onDetails && onDetails(Boolean(event.currentTarget.open))} data-rw-details="">
                    <summary data-rw-action="technical-details"><Translate content="Ui.technicalDetails" /></summary>
                    <div className="rw-details__body">
                        <KeyValueList items={technicalItems(translate, describe, current, data)} />
                    </div>
                </details>
            ) : null}
        </section>
    );
};

StatusHero.propTypes = {
    describe: PropTypes.object.isRequired,
    actions: PropTypes.object.isRequired,
    data: PropTypes.object.isRequired,
    status: PropTypes.object,
    runtimes: PropTypes.array,
    compact: PropTypes.bool,
    logTail: PropTypes.shape({ text: PropTypes.string, error: PropTypes.object }),
    busy: PropTypes.string,
    showActions: PropTypes.bool,
    copyText: PropTypes.string,
    statusError: PropTypes.string,
    statusUpdatedAt: PropTypes.string,
    onRetry: PropTypes.func,
    onAction: PropTypes.func.isRequired,
    onNextStep: PropTypes.func,
    onCauseLink: PropTypes.func,
    detailsOpen: PropTypes.bool,
    onDetails: PropTypes.func,
    showCauses: PropTypes.bool,
    extra: PropTypes.node,
};

export default StatusHero;
