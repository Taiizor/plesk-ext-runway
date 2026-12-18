// Copyright 2026 Taiizor. Licensed under the MIT License.

import { expect, test } from 'bun:test';
import { carryNotSetUp, checkCapture } from '../../scripts/refresh-fixtures.ts';
import { clone, demo } from './fixtures';

// scripts/refresh-fixtures.ts on the plain demo data, which has no domain without an application:
// the capture of the last refresh is carried over as a whole (the page answer and its rows), or
// the script refuses. It once kept the page answer alone, wrote two files whose list no longer
// held the domain, and ended with exit code 0: fixtures.test.js and wizard.test.js failed after
// the first refresh. The functions are tested without a panel; importing the script runs nothing.

const LISTS = ['overview', 'overviewPoll'];

/** What a refresh captures while the panel lists no domain without an application. */
const withoutOpenDomain = data => {
    const fresh = clone(data);
    delete fresh.apps.notSetUp;
    LISTS.filter(list => fresh[list]).forEach(list => {
        fresh[list].apps = fresh[list].apps.filter(row => row.configured);
    });
    return fresh;
};
const message = action => {
    try {
        action();
    } catch (error) {
        return error.message;
    }
    return null;
};

test('the captured fixtures pass the check the script applies before it writes', () => {
    expect(checkCapture(demo.admin)).toEqual([]);
    expect(checkCapture(demo.customer)).toEqual([]);
});

test('no domain without an application: the last capture is carried over with its rows', () => {
    for (const role of ['admin', 'customer']) {
        const previous = demo[role];
        const fresh = withoutOpenDomain(previous);
        const untouched = JSON.stringify(fresh);
        // What the script wrote before: the page answer without its row. The check names it.
        const broken = clone(fresh);
        broken.apps.notSetUp = clone(previous.apps.notSetUp);
        expect(checkCapture(broken)).toContain('overview.apps lists 0 domains without an application; the tests rely on exactly one');
        // Now: the page answer and its row in every list, at the place it had.
        const { data, carried } = carryNotSetUp(fresh, previous);
        expect(carried).toBe(previous.apps.notSetUp.app.domain.name);
        expect(checkCapture(data)).toEqual([]);
        expect(data.apps.notSetUp).toEqual(previous.apps.notSetUp);
        LISTS.filter(list => previous[list]).forEach(list => {
            expect([role, list, data[list].apps]).toEqual([role, list, previous[list].apps]);
        });
        expect(Object.keys(data).sort()).toEqual(Object.keys(fresh).sort());
        // The fresh capture is not changed, and neither is the previous one.
        expect(JSON.stringify(fresh)).toBe(untouched);
        // The carried rows are copies: a later edit of the result does not reach the fixture.
        data.overview.apps.forEach(row => {
            row.domain = 'changed';
        });
        expect(previous.overview.apps.some(row => row.domain === 'changed')).toBe(false);
    }
});

test('a panel that lists a domain without an application is captured as it is', () => {
    const fresh = clone(demo.admin);
    fresh.apps.notSetUp.app.domain.displayName = 'just captured';
    const { data, carried } = carryNotSetUp(fresh, demo.customer);
    expect(carried).toBe(null);
    expect(data).toBe(fresh);
    expect(data.apps.notSetUp.app.domain.displayName).toBe('just captured');
});

test('nothing to carry over, or a capture that no longer fits: the script refuses and says what to do', () => {
    const fresh = withoutOpenDomain(demo.admin);
    const open = demo.admin.apps.notSetUp.app.domain.name;
    // No earlier file at all: the two commands that create and remove a subdomain are printed.
    expect(message(() => carryNotSetUp(fresh, null))).toContain('there is no earlier capture of one to keep');
    expect(message(() => carryNotSetUp(fresh, null))).toContain('plesk bin subdomain --create fresh -domain ');
    expect(message(() => carryNotSetUp(fresh, null))).toContain('plesk bin subdomain --remove fresh -domain ');
    // An earlier file without the page answer, or with the page answer and without its row
    // (what the script wrote before this check existed).
    expect(message(() => carryNotSetUp(fresh, withoutOpenDomain(demo.admin)))).toContain('there is no earlier capture of one to keep');
    const rowless = clone(demo.admin);
    rowless.overviewPoll.apps = rowless.overviewPoll.apps.filter(row => row.configured);
    expect(message(() => carryNotSetUp(fresh, rowless))).toContain(`the earlier capture has no row for ${open} in overviewPoll.apps`);
    // The carried domain would collide with one the panel has now (its id, or its name).
    const taken = clone(fresh);
    taken.overview.apps[0].domainId = demo.admin.apps.notSetUp.app.domain.id;
    expect(message(() => carryNotSetUp(taken, demo.admin))).toContain('collides with a domain the panel has now');
    const named = clone(fresh);
    named.overview.apps[0].domain = demo.admin.apps.notSetUp.app.domain.name;
    expect(message(() => carryNotSetUp(named, demo.admin))).toContain('collides with a domain the panel has now');
    // The API changed since: a new field of the rows, or of the page answer, would be missing
    // from the carried answers without anybody noticing.
    const widerRows = clone(fresh);
    widerRows.overview.apps.forEach(row => {
        row.somethingNew = true;
    });
    expect(message(() => carryNotSetUp(widerRows, demo.admin))).toContain('the rows of api/overview have other fields');
    const widerPage = clone(fresh);
    widerPage.apps.running.app.somethingNew = true;
    expect(message(() => carryNotSetUp(widerPage, demo.admin))).toContain('the answer of api/app has other fields');
    // A new field of api/context (preferences, the user key) is captured fresh and needs nothing.
    const widerContext = clone(fresh);
    widerContext.context.prefs = { view: 'simple' };
    expect(checkCapture(carryNotSetUp(widerContext, demo.admin).data)).toEqual([]);
    // Every refusal left the fresh capture alone.
    expect(fresh.apps.notSetUp).toBe(undefined);
});

test('the check before writing: what the tests rely on', () => {
    const edited = change => {
        const data = clone(demo.admin);
        change(data);
        return checkCapture(data);
    };
    expect(edited(data => {
        delete data.apps.notSetUp;
    })).toContain('apps.notSetUp (the page answer of a domain without an application) is missing');
    expect(edited(data => {
        data.apps.notSetUp = clone(data.apps.running);
    })).toContain('apps.notSetUp is the answer of a domain that has an application');
    // Two domains without an application: the Domain step of the wizard would not preselect one.
    expect(edited(data => {
        data.overview.apps.push({ ...data.overview.apps.filter(row => !row.configured)[0], domainId: 9999, domain: 'second.example' });
    })).toEqual(['overview.apps lists 2 domains without an application; the tests rely on exactly one']);
    expect(edited(data => {
        data.overview.apps.push(clone(data.overview.apps[0]));
    })).toContain('overview.apps lists a domain twice');
    // Another domain without an application than the one whose page was captured.
    expect(edited(data => {
        data.overviewPoll.apps.filter(row => !row.configured)[0].domain = 'other.example';
    })).toEqual([`overviewPoll.apps lists other.example as the domain without an application, apps.notSetUp is ${demo.admin.apps.notSetUp.app.domain.name}`]);
    // A demo application in another state than the tests expect.
    const running = demo.admin.apps.running.app.domain.name;
    expect(edited(data => {
        data.overview.apps.filter(row => row.domain === running)[0].state = 'failed';
    })).toEqual([`overview.apps has no row in the state "running" for apps.running (${running})`]);
    expect(checkCapture({})).toEqual(['overview.apps is missing']);
});
