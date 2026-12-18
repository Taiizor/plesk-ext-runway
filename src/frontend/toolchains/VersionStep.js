// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Button, Input, Select, SelectOption, Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { isolate } from '../lib/format';
import { OTHER_VERSION } from '../lib/toolchains';
import { icon } from '../ui/icons';
import InlineNotice from '../ui/InlineNotice';

/**
 * The version step of the install drawer (docs/UI-REDESIGN.md section 3.6): one searchable select
 * filled from the helper's list of installable versions, newest first, an installed one marked
 * "(installed)", with "Other version or channel" as its last option, which shows a text field
 * that the runtime's version rule checks (left to right, never corrected or capitalised). "Reload
 * list" reads the list again from the network. The drawer decides the value (the first stable
 * version until the user chooses; "Other" at once where there is no list) and passes the texts of
 * the errors: `typedError` of the rule, `fieldError` of the server, under the field it belongs to.
 */
const VersionStep = ({ id, list, loading, error = null, installed, value = null, custom, hasDefault, runtime, typedError = null, fieldError = null, onSelect, onCustom, onReload }) => {
    const translate = useTranslate();
    const other = value === OTHER_VERSION;
    const customError = other ? typedError || fieldError : null;
    const selectError = other ? null : fieldError;
    const labelOf = item => {
        const text = isolate(String(item.label || item.id));
        return installed.indexOf(String(item.id)) === -1 ? text : translate('Toolchains.installedOption', { version: text });
    };
    return (
        <div className="rw-tc-version-step">
            {error ? (
                <InlineNotice intent="warning" title={<Translate content="Toolchains.releasesError" />} error={error} detailsLang={error.english ? 'en' : null} />
            ) : null}
            <div className="rw-tc-field">
                <label className="rw-tc-field__label" id={`${id}-version-label`} htmlFor={`${id}-version`}>
                    <Translate content="Toolchains.columnVersion" />
                </label>
                <div className="rw-tc-field__row">
                    <div className="rw-tc-field__control">
                        <Select
                            id={`${id}-version`}
                            aria-labelledby={`${id}-version-label`}
                            searchable
                            size="fill"
                            value={value || undefined}
                            disabled={loading && !list.length}
                            placeholder={loading ? translate('Toolchains.loadingVersions') : undefined}
                            onChange={next => onSelect(next === undefined || next === null ? null : String(next))}
                            data-rw-field="version"
                        >
                            {list.map(item => (
                                <SelectOption key={String(item.id)} value={String(item.id)} label={labelOf(item)}>{labelOf(item)}</SelectOption>
                            ))}
                            <SelectOption key={OTHER_VERSION} value={OTHER_VERSION} label={translate('Toolchains.otherVersion')}>
                                {translate('Toolchains.otherVersion')}
                            </SelectOption>
                        </Select>
                    </div>
                    <Button
                        ghost
                        className="rw-target"
                        icon={icon('refresh')}
                        state={loading ? 'loading' : undefined}
                        data-rw-action="reload-versions"
                        onClick={onReload}
                    >
                        <Translate content="Toolchains.reloadVersions" />
                    </Button>
                </div>
                {hasDefault ? <div className="rw-tc-field__hint rw-secondary" data-rw-hint="default"><Translate content="Task.install.stableDefault" /></div> : null}
                {selectError ? <div className="rw-tc-field__error" data-rw-error="version">{selectError}</div> : null}
            </div>
            {other ? (
                <div className="rw-tc-field">
                    <label className="rw-tc-field__label" htmlFor={`${id}-custom`}><Translate content="Toolchains.otherVersion" /></label>
                    <Input
                        id={`${id}-custom`}
                        className="rw-code-field"
                        size="fill"
                        value={custom}
                        onChange={event => onCustom(event.target.value)}
                        dir="ltr"
                        lang="en"
                        translate="no"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck="false"
                        aria-invalid={customError ? 'true' : undefined}
                        aria-describedby={customError ? `${id}-custom-hint ${id}-custom-error` : `${id}-custom-hint`}
                        data-rw-field="custom-version"
                    />
                    <div className="rw-tc-field__hint rw-secondary" id={`${id}-custom-hint`}>
                        <Translate content="Task.install.otherHint" params={{ runtime: runtime || '' }} />
                    </div>
                    {customError ? <div className="rw-tc-field__error" id={`${id}-custom-error`} data-rw-error="custom-version">{customError}</div> : null}
                </div>
            ) : null}
        </div>
    );
};

VersionStep.propTypes = {
    id: PropTypes.string.isRequired,
    list: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired, label: PropTypes.string })).isRequired,
    loading: PropTypes.bool.isRequired,
    error: PropTypes.object,
    installed: PropTypes.arrayOf(PropTypes.string).isRequired,
    value: PropTypes.string,
    custom: PropTypes.string.isRequired,
    hasDefault: PropTypes.bool.isRequired,
    runtime: PropTypes.node.isRequired,
    typedError: PropTypes.node,
    fieldError: PropTypes.node,
    onSelect: PropTypes.func.isRequired,
    onCustom: PropTypes.func.isRequired,
    onReload: PropTypes.func.isRequired,
};

export default VersionStep;
