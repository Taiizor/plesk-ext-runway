// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Dropdown, Menu, MenuItem, Translate } from '@plesk/plesk-ext-sdk';
import { taskState } from '../../lib/actions';
import { isObject } from '../../lib/format';
import CodeText from '../../ui/CodeText';
import DisabledReason from '../../ui/DisabledReason';
import { icon } from '../../ui/icons';
import { useUid } from '../../ui/uid';
import Found from '../cards/Found';
import { REASON_TEXT } from '../texts';

const text = value => (value === null || value === undefined ? '' : String(value));

/** The trigger files of the application root and whether each is there now (helper inspection), in their order. */
export const TRIGGER_FILES = [{ key: 'deploy', path: 'tmp/deploy.txt' }, { key: 'restart', path: 'tmp/restart.txt' }];

/**
 * Where the application's code lives, for the Source card of the Deployments tab (docs/UI-REDESIGN.md
 * section 6.2): {path, documentRoot, inspect, error, triggers}. `path`: the inspected application
 * root, else the home with the configured folder; `documentRoot`: the domain's document root, for a
 * web application only; `inspect`: the helper's inspection when it could look (else null and
 * `error`, its sentence, when it said why); `triggers`: {deploy, restart} or null.
 */
export const sourceFacts = data => {
    const page = isObject(data) ? data : {};
    const config = isObject(page.config) ? page.config : {};
    const domain = isObject(page.domain) ? page.domain : {};
    const raw = isObject(page.inspect) ? page.inspect : null;
    const error = raw && typeof raw.error === 'string' ? raw.error : null;
    const inspect = raw && !error ? raw : null;
    const home = text(domain.home);
    const root = text(config.appRoot);
    let path = inspect && inspect.path ? text(inspect.path) : '';
    if (!path && root) {
        path = home ? `${home}/${root}` : root;
    }
    const worker = config.mode === 'worker' || config.listen === 'none';
    return {
        path,
        documentRoot: worker ? '' : text(domain.documentRoot),
        inspect,
        error,
        triggers: inspect && isObject(inspect.triggers) ? { deploy: Boolean(inspect.triggers.deploy), restart: Boolean(inspect.triggers.restart) } : null,
    };
};

/**
 * "Code and runtime" on the Deployments tab of the console (the SourceCard of docs/UI-REDESIGN.md
 * section 6.2), read only: the application root (copyable), the document root of a web application,
 * what Runway found there (app/cards/Found.js, the drawer's), and whether the trigger files are there;
 * "Download a binary" and, in its menu, "Create a sample application" (`onTask(id)`: the drawers of
 * both modes, over this tab). A domain without an application has the sample as its button: a
 * download needs a saved application. An action that cannot start now says why (lib/tasks.js
 * taskState()). Changing the folder or the runtime is the section "Code and runtime" of the
 * Settings tab.
 */
const SourceCard = ({ app, onTask }) => {
    const id = useUid('source');
    const { data, describe, ctx } = app;
    const facts = sourceFacts(data);
    const configured = Boolean(app.configured);
    const reasonOf = task => {
        const state = describe ? taskState(task, describe, ctx) : { available: false, reason: 'loading' };
        return state.available ? null : <Translate content={REASON_TEXT[state.reason] || REASON_TEXT.loading} />;
    };
    const sampleReason = reasonOf('sample');
    const sample = (
        <DisabledReason reason={sampleReason} visible={!configured}>
            <Button className="rw-target" icon={icon('add')} onClick={() => onTask('sample')} data-rw-action="sample">
                <Translate content="Domain.project.sample" />
            </Button>
        </DisabledReason>
    );
    return (
        <section className="rw-card rw-console__card rw-stack rw-source-card" aria-labelledby={`${id}-title`} data-rw-console-part="source">
            <h3 className="rw-console__heading" id={`${id}-title`}><Translate content="Card.source.title" /></h3>
            <dl className="rw-reach__list">
                {facts.path ? (
                    <div className="rw-reach__row" data-rw-source-row="path">
                        <dt className="rw-reach__label" id={`${id}-path`}><Translate content="Domain.project.path" /></dt>
                        <dd className="rw-reach__value"><CodeText copy copyLabelledBy={`${id}-path`}>{facts.path}</CodeText></dd>
                    </div>
                ) : null}
                {facts.documentRoot ? (
                    <div className="rw-reach__row" data-rw-source-row="documentRoot">
                        <dt className="rw-reach__label" id={`${id}-docroot`}><Translate content="Domain.form.documentRoot" /></dt>
                        <dd className="rw-reach__value"><CodeText copy copyLabelledBy={`${id}-docroot`}>{facts.documentRoot}</CodeText></dd>
                    </div>
                ) : null}
                {facts.triggers ? (
                    <div className="rw-reach__row" data-rw-source-row="triggers">
                        <dt className="rw-reach__label"><Translate content="Domain.project.triggerFiles" /></dt>
                        <dd className="rw-reach__value">
                            <ul className="rw-source-card__triggers" role="list">
                                {TRIGGER_FILES.map(trigger => (
                                    <li key={trigger.key} data-rw-trigger={trigger.key} data-rw-present={facts.triggers[trigger.key] ? 'true' : 'false'}>
                                        <CodeText>{trigger.path}</CodeText>
                                        {' '}
                                        <span className="rw-secondary">
                                            <Translate content={facts.triggers[trigger.key] ? 'Domain.project.present' : 'Domain.project.absent'} />
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </dd>
                    </div>
                ) : null}
            </dl>
            {facts.inspect || facts.error ? (
                <Found state="ready" inspect={facts.inspect} error={facts.error} runtimes={app.runtimes || []} />
            ) : <p className="rw-secondary" data-rw-found="unavailable"><Translate content="Domain.project.unavailable" /></p>}
            <div className="rw-cluster" data-rw-source-actions="">
                {configured ? (
                    <DisabledReason reason={reasonOf('fetch')} visible>
                        <Button className="rw-target" icon={icon('download')} onClick={() => onTask('fetch')} data-rw-action="fetch">
                            <Translate content="Task.fetch.title" />
                        </Button>
                    </DisabledReason>
                ) : sample}
                {configured ? (
                    <Dropdown
                        menu={(
                            <Menu>
                                <MenuItem icon={icon('add')} disabled={Boolean(sampleReason)} onClick={() => onTask('sample')} data-rw-action="sample">
                                    <Translate content="Domain.project.sampleTitle" />
                                </MenuItem>
                            </Menu>
                        )}
                    >
                        <Button className="rw-target" icon={icon('more')} caret aria-labelledby={`${id}-more ${id}-title`} id={`${id}-more`} data-rw-action="source-more">
                            <Translate content="Ui.more" />
                        </Button>
                    </Dropdown>
                ) : null}
            </div>
        </section>
    );
};

SourceCard.propTypes = {
    app: PropTypes.object.isRequired,
    onTask: PropTypes.func.isRequired,
};

export default SourceCard;
