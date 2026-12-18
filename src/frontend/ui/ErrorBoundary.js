// Copyright 2026 Taiizor. Licensed under the MIT License.

import { Component, createElement, Fragment } from 'react';
import PropTypes from 'prop-types';
import { Translate } from '@plesk/plesk-ext-sdk';
import InlineNotice from './InlineNotice';

const changed = (before, after) => {
    const [first, second] = [before || [], after || []];
    return first.length !== second.length || first.some((value, index) => !Object.is(value, second[index]));
};

/**
 * Keeps a rendering error inside the part that failed (docs/UI-REDESIGN.md section 8.3): only
 * that part shows "This part could not be shown." with "Retry", the rest of the page keeps
 * working. One around every route component (withPage() of ui/PageShell.js), one around the
 * content of PageShell, one per tab and per card grid. "Retry" renders the children again from
 * scratch and calls `onRetry` (to reload what they show). `resetKeys`: the data the children
 * show; when one of them changes while the error is on screen (a poll brought a new answer), the
 * children are tried again without a click. `fallback`: a node, or a function (error, retry)
 * that returns what to show instead of the default notice.
 */
class ErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { error: null, attempt: 0 };
        this.retry = this.retry.bind(this);
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidUpdate(previousProps, previousState) {
        // Only for an error that was already on screen: the render that failed may be the very
        // one that brought the new data.
        if (this.state.error && previousState.error && changed(previousProps.resetKeys, this.props.resetKeys)) {
            this.reset();
        }
    }

    reset() {
        this.setState(state => ({ error: null, attempt: state.attempt + 1 }));
    }

    retry() {
        this.reset();
        if (this.props.onRetry) {
            this.props.onRetry();
        }
    }

    render() {
        const { error, attempt } = this.state;
        const { fallback, children } = this.props;
        if (!error) {
            return <Fragment key={attempt}>{children}</Fragment>;
        }
        if (typeof fallback === 'function') {
            return fallback(error, this.retry);
        }
        if (fallback) {
            return fallback;
        }
        return (
            <InlineNotice
                intent="danger"
                title={<Translate content="Ui.partFailed" />}
                details={error && error.message ? String(error.message) : String(error)}
                detailsLang="en"
                onRetry={this.retry}
            />
        );
    }
}

ErrorBoundary.propTypes = {
    fallback: PropTypes.oneOfType([PropTypes.node, PropTypes.func]),
    onRetry: PropTypes.func,
    resetKeys: PropTypes.array,
    children: PropTypes.node,
};

export default ErrorBoundary;
