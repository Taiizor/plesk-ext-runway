// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, FormFieldCheckbox, Translate } from '@plesk/plesk-ext-sdk';
import { featureOptions, fieldRange } from '../../lib/cards';
import NumberField from '../../ui/NumberField';
import { DefaultsFill } from './opsParts';

/**
 * The drawer of "Preflight checks" (card `preflight`, docs/UI-REDESIGN.md section 3.3): on-demand
 * diagnostics, whether failing checks block a deployment, and the free disk reserve (which the
 * releases card also uses: it shows here while diagnostics or the stored releases are on), with
 * "Fill from server defaults" for administrators. "Run diagnostics" opens the task's drawer in
 * place of this one (no drawer inside a drawer) while the stored diagnostics are on. Its save
 * sends `diagnostics`, `preflight` and `min_free_mb` only and restarts nothing.
 */
const PreflightForm = ({ values, onChange, ctx, readOnly = false }) => {
    const stored = featureOptions(ctx);
    const range = fieldRange(ctx, 'min_free_mb', 'operations');
    return (
        <div className="rw-stack" data-rw-form="preflight">
            <FormFieldCheckbox name="diagnostics" disabled={readOnly} label={<Translate content="Operations.diagnostics" />} />
            {values.diagnostics ? (
                <FormFieldCheckbox
                    name="preflight"
                    disabled={readOnly}
                    label={<Translate content="Operations.preflight" />}
                    description={<Translate content="Operations.preflightHint" />}
                />
            ) : null}
            {values.diagnostics || stored.releases ? (
                <NumberField name="min_free_mb" disabled={readOnly} min={range.min} max={range.max} label={<Translate content="Operations.min_free_mb" />} />
            ) : null}
            <DefaultsFill card="preflight" values={values} onChange={onChange} ctx={ctx} readOnly={readOnly} />
            {stored.diagnostics && typeof ctx.openTask === 'function' ? (
                <div className="rw-cluster">
                    <Button className="rw-target" onClick={() => ctx.openTask('diagnostics')} data-rw-action="open-diagnostics">
                        <Translate content="Operations.runDiagnostics" />
                    </Button>
                </div>
            ) : null}
        </div>
    );
};

PreflightForm.propTypes = {
    values: PropTypes.object.isRequired,
    errors: PropTypes.object,
    onChange: PropTypes.func.isRequired,
    ctx: PropTypes.object.isRequired,
    readOnly: PropTypes.bool,
};

export default PreflightForm;
