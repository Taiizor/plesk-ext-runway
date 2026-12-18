// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Translate } from '@plesk/plesk-ext-sdk';
import { number } from '../lib/fmt';
import { addShortcut, attentionShortcut, serverShortcutCtx, shortcutIds } from '../lib/home';
import { runtimeShortcut, serverShortcut } from '../lib/serverCards';
import CardGrid from '../ui/CardGrid';
import { packageParams } from '../ui/PackageList';
import TaskCard, { textParams } from '../ui/TaskCard';
import { icon } from '../ui/icons';
import { addLimitText, SERVER_ISSUE_TEXT } from './texts';

/**
 * The task shortcuts of the home (docs/UI-REDESIGN.md section 3.4): at most four compact cards in
 * one row, each a task with a live figure. "Add an application" (hidden when every domain has one;
 * disabled with the reason as text when the subscription has reached its limit), "Needs attention"
 * ("Show" filters the list, or opens the one application; "No application needs attention."
 * without a button), and for administrators "Install a runtime" and "Server" (the server's state, or
 * "Server setup: N of 4" while the first-run list of the Server page is open; an update or SELinux
 * is the badge then, and the count a line of its own). Below 768 px the last two
 * are behind "More shortcuts". "Hide shortcuts" takes the row away for the account (View options
 * brings it back).
 *
 * `go` has the targets of the buttons: add(), attention(), open(row), runtime(), server().
 */
const TaskShortcuts = ({ isAdmin, apps, server = null, update = null, toolchains = null, settings = null, prefs = null, failed = null, go, onHide }) => {
    const [expanded, setExpanded] = useState(false);
    // Below 768 px: the shortcuts that "More shortcuts" reveals (marked, hidden by the stylesheet
    // until the row is expanded: a class of the row, not :has(), which older browsers lack). The
    // button stays where it is, so the focus does too.
    const narrow = shortcutIds({ isAdmin, apps, narrow: true });
    const all = shortcutIds({ isAdmin, apps });
    const add = addShortcut(apps);
    const attention = attentionShortcut(apps);
    const cards = {
        add: (
            <TaskCard
                key="add"
                cardId="home-add"
                headingLevel={2}
                title={<Translate content="AddApplication.title" />}
                lines={[<Translate key="text" content="Home.add.text" />]}
                action={{
                    id: 'add-application',
                    label: <Translate content="Home.add.action" />,
                    primary: true,
                    onClick: go.add,
                    disabledReason: add.limit === null ? null : <Translate {...addLimitText(isAdmin, add.limit)} />,
                    reasonVisible: true,
                }}
            />
        ),
        attention: attention.count > 0 ? (
            <TaskCard
                key="attention"
                cardId="home-attention"
                headingLevel={2}
                title={<Translate content="Overview.filterAttention" />}
                badge={{ intent: 'danger', text: <Translate content="Home.count.applications" params={{ count: number(attention.count) }} /> }}
                action={attention.single
                    ? { id: 'open-attention', label: <Translate content="Ui.open" />, onClick: () => go.open(attention.single) }
                    : { id: 'show-attention', label: <Translate content="Ui.show" />, onClick: go.attention }}
            />
        ) : (
            <TaskCard
                key="attention"
                cardId="home-attention"
                headingLevel={2}
                title={<Translate content="Overview.filterAttention" />}
                badge={{ intent: 'success', text: <Translate content="Home.attention.none" /> }}
            />
        ),
    };
    if (isAdmin) {
        const runtime = runtimeShortcut({ toolchains: toolchains || undefined });
        cards.runtime = (
            <TaskCard
                key="runtime"
                cardId="home-runtime"
                headingLevel={2}
                title={<Translate content="Home.runtime.title" />}
                loading={runtime.ready === null}
                badge={runtime.ready === null ? null : { intent: runtime.intent, text: <Translate content="Home.runtime.ready" params={{ count: number(runtime.ready) }} /> }}
                action={{ id: 'install-runtime', label: <Translate content="Home.runtime.action" />, onClick: go.runtime }}
            />
        );
        const state = serverShortcut(serverShortcutCtx({ server, update, toolchains, settings, prefs, errors: failed }));
        const version = state.params && state.params.version ? state.params.version : '';
        let badge = null;
        if (state.state === 'ok') {
            badge = { intent: 'success', text: <Translate content="Home.server.ok" /> };
        } else if (state.state === 'issue') {
            // Missing build tools are named as package names (lang="en", never translated).
            const params = state.issue === 'buildToolsMissing' ? packageParams(state.params) : textParams(state.params);
            badge = { intent: state.intent, text: <Translate content={SERVER_ISSUE_TEXT[state.issue]} params={params} /> };
        } else if (state.state === 'setup') {
            badge = { intent: 'info', text: <Translate content="Home.server.setup" params={{ done: number(state.setup.done), total: number(state.setup.total) }} /> };
        }
        const upToDate = state.state === 'ok' && update && update.latest && !update.available;
        // An issue that the open first-run list does not hide: the list's count is the last line.
        const setupLine = state.state === 'issue' && state.setup
            ? <Translate key="setup" content="Home.server.setup" params={{ done: number(state.setup.done), total: number(state.setup.total) }} /> : null;
        cards.server = (
            <TaskCard
                key="server"
                cardId="home-server"
                headingLevel={2}
                title={<Translate content="Nav.server" />}
                loading={state.state === 'loading'}
                badge={badge}
                lines={[
                    version && state.issue !== 'updateAvailable' && state.issue !== 'updateFailed'
                        ? <Translate key="version" content="Home.server.version" params={textParams({ version })} /> : null,
                    upToDate ? <Translate key="current" content="Overview.updateCurrent" /> : null,
                    setupLine,
                ]}
                action={{ id: 'open-server', label: <Translate content="Ui.open" />, onClick: go.server }}
            />
        );
    }
    const extra = all.shown.filter(id => narrow.shown.indexOf(id) === -1);
    const cardId = id => `rw-shortcut-${id}`;
    return (
        <div className={expanded ? 'rw-home-shortcuts rw-home-shortcuts--expanded' : 'rw-home-shortcuts'} data-rw-shortcuts="">
            <CardGrid id="shortcuts">
                {all.shown.map(id => (
                    <div
                        key={id}
                        id={cardId(id)}
                        className={extra.indexOf(id) !== -1 ? 'rw-home-shortcut rw-home-shortcut--extra' : 'rw-home-shortcut'}
                        data-rw-shortcut={id}
                        data-rw-extra={extra.indexOf(id) !== -1 ? 'true' : undefined}
                    >
                        {cards[id]}
                    </div>
                ))}
            </CardGrid>
            <div className="rw-home-shortcuts__end">
                {narrow.more ? (
                    <Button
                        ghost
                        className="rw-target rw-home-shortcuts__more"
                        aria-expanded={expanded ? 'true' : 'false'}
                        aria-controls={extra.map(cardId).join(' ')}
                        onClick={() => setExpanded(!expanded)}
                        data-rw-action="more-shortcuts"
                    >
                        <Translate content="Home.shortcuts.more" />
                    </Button>
                ) : null}
                <Button ghost className="rw-target" icon={icon('hide')} onClick={onHide} data-rw-action="hide-shortcuts">
                    <Translate content="Home.shortcuts.hide" />
                </Button>
            </div>
        </div>
    );
};

TaskShortcuts.propTypes = {
    isAdmin: PropTypes.bool.isRequired,
    apps: PropTypes.array.isRequired,
    server: PropTypes.object,
    update: PropTypes.object,
    toolchains: PropTypes.object,
    settings: PropTypes.object,
    prefs: PropTypes.object,
    failed: PropTypes.object,
    go: PropTypes.shape({
        add: PropTypes.func.isRequired,
        attention: PropTypes.func.isRequired,
        open: PropTypes.func.isRequired,
        runtime: PropTypes.func.isRequired,
        server: PropTypes.func.isRequired,
    }).isRequired,
    onHide: PropTypes.func.isRequired,
};

export default TaskShortcuts;
