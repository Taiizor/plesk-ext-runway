// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { featureOptions, fieldRange } from '../../lib/cards';
import NumberField from '../../ui/NumberField';
import ReleaseHistory from '../views/ReleaseHistory';
import { DefaultsFill } from './opsParts';

/**
 * The drawer of "Deployment history" (card `history`, docs/UI-REDESIGN.md section 3.3): keep the
 * history and how many records, with "Fill from server defaults" for administrators; while the
 * stored history is on, "Recent deployments" (each with its kind, result, time, duration, who
 * started it and "View log", which opens the record's own stored log in the log viewer in place of
 * this drawer: the logs task with `source=deployment`, WP3.5) and "Activity" (the audit events) below the form, read again while the drawer is open (app/CardDrawers.js). Its save
 * sends `history` and `history_limit` only and restarts nothing. In the Settings section of the
 * console (`ctx.lists` false, WP5.2) the form stands alone: the lists are the Deployments tab's.
 */
const HistoryForm = ({ values, onChange, ctx, readOnly = false }) => {
    const range = fieldRange(ctx, 'history_limit', 'operations');
    const viewLog = id => ctx.openTask('logs', { source: 'deployment', deployment: id });
    return (
        <div className="rw-stack rw-stack--loose" data-rw-form="history">
            <div className="rw-stack">
                <FormFieldCheckbox name="history" disabled={readOnly} label={<Translate content="Operations.history" />} />
                {values.history ? (
                    <NumberField
                        name="history_limit"
                        disabled={readOnly}
                        min={range.min}
                        max={range.max}
                        label={<Translate content="Card.history.limit" />}
                        description={<Translate content="Operations.historyHint" />}
                    />
                ) : null}
                <DefaultsFill card="history" values={values} onChange={onChange} ctx={ctx} readOnly={readOnly} />
            </div>
            {featureOptions(ctx).history && ctx.lists !== false ? <ReleaseHistory operations={ctx.operations} ctx={ctx} show={['deployments', 'activity']} onViewLog={viewLog} /> : null}
        </div>
    );
};

HistoryForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default HistoryForm;
