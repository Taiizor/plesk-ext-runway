// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, FormField, Select, SelectOption, Translate } from '@plesk/plesk-ext-sdk';
import { isolate } from '../lib/format';
import { ADD_DOMAIN_URL } from '../home/Home';
import EmptyState from '../ui/EmptyState';
import { icon } from '../ui/icons';
import { useRouter } from '../lib/router';

/**
 * The Domain step of the wizard (docs/UI-REDESIGN.md section 4.4), only on /add without a
 * domain: the library's Select with search over the domains without an application (a single one
 * is preselected by the page). Choosing one loads its api/app; the preflight then speaks on this
 * step. Without any: "Every domain you can manage already has an application.", with the way back
 * and, for administrators, Plesk's "Add domain".
 */
const StepDomain = ({ options, isAdmin, onChoose }) => {
    const router = useRouter();
    if (!options.length) {
        return (
            <div data-rw-wizard-empty="">
                <EmptyState
                    title={<Translate content="Wizard.domain.none" />}
                    action={(
                        <div className="rw-cluster">
                            <Button className="rw-target" onClick={() => router && router.go('/overview')} data-rw-action="back-to-applications">
                                <Translate content="Ui.backToApplications" />
                            </Button>
                            {isAdmin ? (
                                <Button className="rw-target" component="a" href={ADD_DOMAIN_URL} icon={icon('add')} data-rw-action="add-domain">
                                    <Translate content="Home.addDomain" />
                                </Button>
                            ) : null}
                        </div>
                    )}
                />
            </div>
        );
    }
    return (
        <FormField name="domain" label={<Translate content="Overview.columnDomain" />} required>
            {({ getId, getValue, setValue }) => (
                <Select
                    id={getId()}
                    size="fill"
                    searchable
                    value={getValue() || undefined}
                    onChange={next => {
                        setValue(next);
                        onChoose(next);
                    }}
                    data-rw-wizard-domain=""
                >
                    {options.map(option => (
                        <SelectOption key={option.id} value={String(option.id)}>{isolate(option.name)}</SelectOption>
                    ))}
                </Select>
            )}
        </FormField>
    );
};

StepDomain.propTypes = {
    options: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired, name: PropTypes.string.isRequired })).isRequired,
    isAdmin: PropTypes.bool.isRequired,
    onChoose: PropTypes.func.isRequired,
};

export default StepDomain;
