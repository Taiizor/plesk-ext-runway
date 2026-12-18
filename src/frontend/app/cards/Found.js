// Copyright 2026 Taiizor. Licensed under the MIT License.

import { createElement } from 'react';
import PropTypes from 'prop-types';
import { Translate, useTranslate } from '@plesk/plesk-ext-sdk';
import { number } from '../../lib/fmt';
import { isObject, runtimeName } from '../../lib/format';
import { detection } from '../../lib/wizard';
import { useUid } from '../../ui/uid';

/** How many names of the folder are shown. */
const MAX_ENTRIES = 12;

/**
 * "What Runway found" in the application root (card `source`, docs/UI-REDESIGN.md section 3.3),
 * read only: the first files of the folder as code, "Runway detected a Go project." with the
 * runtime's name and the detected facts as untranslated chips, or why there is nothing to show
 * (the folder does not exist yet, it is empty, it could not be checked). `state`: "loading"
 * while a typed folder is being inspected, else "ready"; `error`: the server's sentence.
 */
const Found = ({ state, inspect = null, error = null, runtimes = [] }) => {
    const translate = useTranslate();
    const titleId = useUid('found');
    let body;
    const failed = error || !isObject(inspect) || typeof inspect.error === 'string';
    if (state === 'loading') {
        body = <p className="rw-secondary" data-rw-found="loading"><Translate content="Common.loading" /></p>;
    } else if (failed) {
        body = <p data-rw-found="error">{error || <Translate content="Card.source.inspectFailed" />}</p>;
    } else if (inspect.exists === false) {
        body = <p data-rw-found="missing"><Translate content="Domain.project.missing" /></p>;
    } else {
        const entries = Array.isArray(inspect.entries) ? inspect.entries.map(String) : [];
        const count = typeof inspect.entry_count === 'number' ? inspect.entry_count : entries.length;
        const shown = entries.slice(0, MAX_ENTRIES);
        const rest = count - shown.length;
        const detected = detection(inspect, runtimes);
        const first = detected[0] || null;
        const meta = first ? runtimes.filter(item => isObject(item) && item.key === first.key)[0] : null;
        body = (
            <div className="rw-stack rw-stack--tight">
                {shown.length ? (
                    <div className="rw-found__files" data-rw-found="files">
                        <span className="rw-found__label"><Translate content="Domain.project.files" /></span>
                        <ul className="rw-chips" role="list">
                            {shown.map(name => <li key={name} className="rw-chip" dir="ltr" lang="en" translate="no">{name}</li>)}
                        </ul>
                        {rest > 0 ? (
                            <span className="rw-secondary">
                                <Translate content={inspect.more ? 'Domain.project.moreFilesCapped' : 'Domain.project.moreFiles'} params={{ count: number(rest) }} />
                            </span>
                        ) : null}
                    </div>
                ) : <p data-rw-found="empty"><Translate content="Domain.project.empty" /></p>}
                {first && meta ? (
                    <div className="rw-stack rw-stack--tight" data-rw-found="detected">
                        <p><Translate content="Card.source.detected" params={{ runtime: runtimeName(translate, meta) }} /></p>
                        {first.facts.length ? (
                            <ul className="rw-chips" role="list">
                                {first.facts.map(fact => <li key={fact} className="rw-chip" dir="ltr" lang="en" translate="no">{fact}</li>)}
                            </ul>
                        ) : null}
                    </div>
                ) : (shown.length ? <p className="rw-secondary" data-rw-found="nothing"><Translate content="Domain.project.nothingDetected" /></p> : null)}
            </div>
        );
    }
    return (
        <section className="rw-found" aria-labelledby={titleId} data-rw-found-root="">
            <div className="rw-found__title" id={titleId}><Translate content="Card.source.found" /></div>
            {body}
        </section>
    );
};

Found.propTypes = {
    state: PropTypes.oneOf(['loading', 'ready']).isRequired,
    inspect: PropTypes.object,
    error: PropTypes.node,
    runtimes: PropTypes.array,
};

export default Found;
