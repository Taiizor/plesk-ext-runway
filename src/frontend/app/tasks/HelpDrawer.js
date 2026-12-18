// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Drawer, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { cardById } from '../../lib/cards';
import { k } from '../../lib/keys';
import { isObject, runtimeName } from '../../lib/format';
import CodeText from '../../ui/CodeText';
import { icon } from '../../ui/icons';
import LiveRegion from '../../ui/LiveRegion';
import { useUid } from '../../ui/uid';
import { TRIGGERS } from '../cards/TriggersForm';
import { runtimeMeta } from '../labels';

/** The variables Runway gives the application, with what each holds (the old Help tab's reference). */
export const ENV_REFERENCE = [
    { name: 'PORT', text: k('Domain.help.envPort') },
    { name: 'HOST', text: k('Domain.help.envHost') },
    { name: 'LISTEN_ADDR', text: k('Domain.help.envListenAddr') },
    { name: 'RUNWAY_SOCKET', text: k('Domain.help.envSocket') },
    { name: 'RUNWAY_LISTEN', text: k('Domain.help.envListen') },
    { name: 'RUNWAY_APP_ROOT', text: k('Domain.help.envAppRoot') },
];

/** The features the help leads to: their card's title, its benefit line and "Open". */
export const HELP_CARDS = ['releases', 'notifications', 'schedules'];

/**
 * The release notes of 1.6.0, whose "What moved" table says where every page, tab and section of
 * 1.5.0 went (docs/UI-REDESIGN.md section 12.3; the same table is in CHANGELOG.md and src/CHANGES.md).
 */
export const MOVED_NOTES_URL = 'https://github.com/Taiizor/plesk-ext-runway/releases/tag/v1.6.0';

/**
 * "How deployment works" (task `help`, docs/UI-REDESIGN.md sections 3.2 and 6.4), one drawer for both
 * modes: deploying with a trigger file or Plesk Git (the two commands to copy), rolling back, getting
 * notified and scheduling a task (each with its card's benefit line and "Open", which opens the card
 * in place of the help where the application has one), the variables Runway gives the application,
 * the runtime's documentation, and "What moved" for those who know the interface of 1.5.0 (a note
 * with the link to the release notes of 1.6.0, which list where everything went). `onOpenCard`: null where no card can open (no application yet).
 */
const HelpDrawer = ({ open, runtimes = [], runtime = '', onOpenCard = null, onClose }) => {
    const translate = useTranslate();
    const id = useUid('help');
    const meta = runtimeMeta(runtimes, runtime);
    const section = (key, title, body) => (
        <section key={key} className="rw-stack rw-stack--tight rw-help__section" aria-labelledby={`${id}-${key}`} data-rw-help={key}>
            <h3 className="rw-ops-section__title" id={`${id}-${key}`}>{title}</h3>
            {body}
        </section>
    );
    return (
        <Drawer
            isOpen={open}
            title={<Translate content="Task.help.title" />}
            placement="right"
            size="sm"
            onClose={onClose}
            className="rw-overlay rw-task-drawer"
            data-rw-drawer="task-help"
        >
            {open ? (
                <div className="rw-stack rw-stack--loose" data-rw-task="help">
                    {section('deploy', <Translate content="Task.deploy.title" />, [
                        <p key="triggers"><Translate content="Domain.help.triggers" /></p>,
                        <dl key="commands" className="rw-reach__list">
                            {TRIGGERS.map(trigger => (
                                <div key={trigger.id} className="rw-reach__row" data-rw-trigger={trigger.id}>
                                    <dt className="rw-reach__label" id={`${id}-${trigger.id}`}><Translate content={trigger.label} /></dt>
                                    <dd className="rw-reach__value"><CodeText copy copyLabelledBy={`${id}-${trigger.id}`}>{trigger.command}</CodeText></dd>
                                </div>
                            ))}
                        </dl>,
                        <p key="git" className="rw-secondary"><Translate content="Domain.help.git" /></p>,
                    ])}
                    {HELP_CARDS.map(card => {
                        const entry = cardById(card);
                        return section(card, <Translate content={entry.title} />, [
                            <p key="benefit">{entry.benefit ? <Translate content={entry.benefit} /> : null}</p>,
                            onOpenCard ? (
                                <div key="open" className="rw-cluster">
                                    <Button ghost className="rw-target" id={`${id}-${card}-open`} aria-labelledby={`${id}-${card}-open ${id}-${card}`} onClick={() => onOpenCard(card)} data-rw-action="open-card" data-rw-card-target={card}>
                                        <Translate content="Ui.open" />
                                    </Button>
                                </div>
                            ) : null,
                        ]);
                    })}
                    {section('env', <Translate content="Domain.form.env" />, [
                        <p key="intro"><Translate content="Domain.help.intro" /></p>,
                        <dl key="list" className="rw-reach__list" data-rw-env-reference="">
                            {ENV_REFERENCE.map(item => (
                                <div key={item.name} className="rw-reach__row">
                                    <dt className="rw-reach__label"><CodeText>{item.name}</CodeText></dt>
                                    <dd className="rw-reach__value"><Translate content={item.text} /></dd>
                                </div>
                            ))}
                        </dl>,
                    ])}
                    {isObject(meta) && meta.docs_url ? (
                        <p data-rw-help="docs">
                            <Button component="a" ghost className="rw-target" icon={icon('external')} href={meta.docs_url} target="_blank" rel="noopener noreferrer" data-rw-action="docs">
                                <Translate content="Domain.help.docs" params={{ runtime: runtimeName(translate, meta) }} />
                            </Button>
                        </p>
                    ) : null}
                    {section('moved', <Translate content="Task.help.moved" />, [
                        <p key="text"><Translate content="Task.help.movedText" /></p>,
                        <p key="notes">
                            <Button component="a" ghost className="rw-target" icon={icon('external')} href={MOVED_NOTES_URL} target="_blank" rel="noopener noreferrer" data-rw-action="release-notes">
                                <Translate content="Overview.releaseNotes" />
                            </Button>
                        </p>,
                    ])}
                    <LiveRegion />
                </div>
            ) : null}
        </Drawer>
    );
};

HelpDrawer.propTypes = {
    open: PropTypes.bool.isRequired,
    runtimes: PropTypes.array,
    runtime: PropTypes.string,
    onOpenCard: PropTypes.func,
    onClose: PropTypes.func.isRequired,
};

export default HelpDrawer;
