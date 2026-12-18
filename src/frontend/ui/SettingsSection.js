// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Form, Heading, Icon } from '@plesk/plesk-ext-sdk';
import { icon } from './icons';
import { useUid } from './uid';

const ignoreSubmit = () => null;

/**
 * One section of a page that edits several cards inline (docs/UI-REDESIGN.md sections 3.5, 6.2 and
 * 9.4): the Settings tab of the Advanced console, and "Edit all policies on one page" of the Server
 * page. Its title is a heading (h2) that takes the focus when the section is opened by its address;
 * each of its `parts` is a card (with the card's title as an h3 and its benefit line where the
 * section holds several cards) whose `body` is the same form component a card drawer hosts.
 *
 * The forms are bound by name inside one library Form (`form`: {values, errors, onChange}): no
 * buttons of its own (the page's save bar saves), and Enter never submits it (the library submits
 * on Enter through a hidden input; that submit is ignored, section 6.3). A part that is not a form
 * (a read-only card, the danger zone's actions) is rendered as it is; `children` follow the parts.
 *
 * A part with `open` (true or false) of a section with several cards folds: its heading is the
 * button that opens and closes it (`aria-expanded`, `onToggle()`), so a section of five cards stays
 * about one screen; the page keeps open what is named, changed or wrong. A folded part's values stay
 * in the page's form.
 */
const SettingsSection = ({ id, title, parts, form = null, children = null, headingLevel = 2 }) => {
    const uid = useUid(`section-${id}`);
    const many = parts.length > 1;
    const rendered = parts.map(part => {
        const folds = many && typeof part.open === 'boolean';
        const open = !folds || part.open;
        let heading = null;
        if (many && part.title && folds) {
            heading = (
                <Heading level={headingLevel + 1} className="rw-settings-part__title" id={`${uid}-${part.id}`}>
                    <button
                        type="button"
                        className="rw-settings-part__toggle"
                        aria-expanded={open ? 'true' : 'false'}
                        aria-controls={`${uid}-${part.id}-body`}
                        onClick={() => (part.onToggle ? part.onToggle() : null)}
                        data-rw-part-heading={part.id}
                    >
                        <Icon name={icon(open ? 'collapse' : 'expand')} size="16" aria-hidden="true" />
                        <span>{part.title}</span>
                    </button>
                </Heading>
            );
        } else if (many && part.title) {
            heading = (
                <Heading level={headingLevel + 1} className="rw-settings-part__title" id={`${uid}-${part.id}`} tabIndex={-1} data-rw-part-heading={part.id}>
                    {part.title}
                </Heading>
            );
        }
        return (
            <div key={part.id} className="rw-settings-part" data-rw-part={part.id} data-rw-part-open={open ? 'true' : 'false'}>
                {heading}
                {many && part.benefit ? <p className="rw-secondary rw-settings-part__benefit">{part.benefit}</p> : null}
                {open ? <div className="rw-settings-part__body" id={`${uid}-${part.id}-body`}>{part.body}</div> : null}
            </div>
        );
    });
    return (
        <section className="rw-settings-section" aria-labelledby={`${uid}-title`} data-rw-section={id}>
            <Heading level={headingLevel} className="rw-settings-section__title" id={`${uid}-title`} tabIndex={-1} data-rw-section-heading={id}>
                {title}
            </Heading>
            {form ? (
                <Form
                    values={form.values}
                    errors={form.errors}
                    onFieldChange={form.onChange}
                    onSubmit={ignoreSubmit}
                    submitButton={false}
                    applyButton={false}
                    cancelButton={false}
                    vertical
                    className="rw-settings-section__form"
                    footerClassName="rw-settings-section__footer"
                >
                    {rendered}
                </Form>
            ) : rendered}
            {children}
        </section>
    );
};

SettingsSection.propTypes = {
    id: PropTypes.string.isRequired,
    title: PropTypes.node.isRequired,
    parts: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.node,
        benefit: PropTypes.node,
        body: PropTypes.node,
        open: PropTypes.bool,
        onToggle: PropTypes.func,
    })).isRequired,
    form: PropTypes.shape({ values: PropTypes.object.isRequired, errors: PropTypes.object, onChange: PropTypes.func.isRequired }),
    children: PropTypes.node,
    headingLevel: PropTypes.oneOf([2, 3]),
};

export default SettingsSection;
