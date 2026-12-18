// Copyright 2026 Taiizor. Licensed under the MIT License.

import BackupForm from './BackupForm';
import CommandsForm from './CommandsForm';
import EnvForm from './EnvForm';
import HealthForm from './HealthForm';
import HistoryForm from './HistoryForm';
import IsolationForm from './IsolationForm';
import LimitsForm from './LimitsForm';
import NotificationsForm from './NotificationsForm';
import PreflightForm from './PreflightForm';
import ProcessesForm from './ProcessesForm';
import ReleasesForm from './ReleasesForm';
import SchedulesForm from './SchedulesForm';
import SourceForm from './SourceForm';
import TriggersForm from './TriggersForm';
import WebForm from './WebForm';
import ZeroDowntimeForm from './ZeroDowntimeForm';

/**
 * The form of each card of the registry (lib/cards.js) that has one, by card id
 * (docs/UI-REDESIGN.md sections 3.1 and 9.6). A form receives {values, errors, onChange, ctx,
 * readOnly} and nothing else; CardDrawer hosts it in simple mode, the Settings section of the
 * Advanced console in phase 5. The registry itself stays pure (no component in lib/): the forms are
 * attached here, as the Server page attaches its own (server/ServerPage.js). The later packages of
 * phase 3 add theirs, and lib/targets.js BUILT.cards names every card whose drawer exists. The
 * danger zone (WP3.3) has no form: its drawer holds two confirmed actions (DangerForm.js, hosted by
 * app/CardDrawers.js as the drawer's view). The five cards of api/app/operations (WP3.4) share the
 * parts of opsParts.js ("Fill from server defaults", their requests besides the save). The
 * scheduled tasks (WP3.5) are a list of rows on their own endpoint (app/views/ScheduleList.js).
 */
export const CARD_FORMS = {
    source: SourceForm,
    commands: CommandsForm,
    env: EnvForm,
    web: WebForm,
    health: HealthForm,
    triggers: TriggersForm,
    zerodowntime: ZeroDowntimeForm,
    history: HistoryForm,
    preflight: PreflightForm,
    releases: ReleasesForm,
    processes: ProcessesForm,
    schedules: SchedulesForm,
    notifications: NotificationsForm,
    backup: BackupForm,
    limits: LimitsForm,
    isolation: IsolationForm,
};

/** The form of a card, or null. */
export const formOf = id => (Object.prototype.hasOwnProperty.call(CARD_FORMS, id) ? CARD_FORMS[id] : null);

export default CARD_FORMS;
