// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import ScheduleList from '../views/ScheduleList';

/**
 * The drawer of "Scheduled tasks" (card `schedules`, docs/UI-REDESIGN.md sections 3.3 and 6.2): the
 * list of the tasks (app/views/ScheduleList.js) with its rows edited in place; CardDrawer saves every
 * changed, added and removed task with one request to api/app/schedules (the whole list), which
 * restarts nothing, and asks first when the save deletes tasks (app/CardDrawers.js). "Run now" and
 * "View output" act at once, without a save.
 */
const SchedulesForm = ({ values, errors = {}, onChange, ctx, readOnly = false }) => (
    <div data-rw-form="schedules">
        <ScheduleList
            rows={Array.isArray(values.schedules) ? values.schedules : []}
            errors={errors}
            onChange={onChange}
            answer={ctx.schedules || null}
            onAnswer={ctx.setSchedules || null}
            api={ctx.api || null}
            siteId={ctx.siteId || null}
            readOnly={readOnly}
            item={ctx.item || null}
        />
    </div>
);

SchedulesForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default SchedulesForm;
