// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * bun run test:a11y (docs/UI-REDESIGN.md section 11.1): the contrast gate and the keyboard gate, one
 * after the other and each to its end, so a failing contrast gate does not keep the keyboard gate
 * from running and from reporting. The exit code is 1 when either failed. Also what both gates need
 * before they measure: metric samples for the charts and the decision about the customer's views.
 *
 * Usage: bun run test:a11y, or bun.exe scripts/a11y-gates.ts from WSL (each gate alone:
 * bun scripts/a11y-contrast.ts, bun scripts/a11y-keyboard.ts).
 */

import { join } from 'node:path';

export const GATES = ['scripts/a11y-contrast.ts', 'scripts/a11y-keyboard.ts'];

/** Runs every gate (to the end, whatever the one before did) and returns the exit code: 1 when any failed. */
export const runGates = async (gates: string[], run: (gate: string) => Promise<number>, log: (text: string) => void = console.log) => {
    const failed: string[] = [];
    for (const gate of gates) {
        let code = 1;
        try {
            code = await run(gate);
        } catch (error) {
            log('FAIL  ' + gate + ' did not run: ' + String(error).slice(0, 300));
        }
        if (code !== 0) {
            failed.push(gate + ' (exit ' + code + ')');
        }
    }
    log(failed.length ? 'test:a11y FAILED: ' + failed.join(', ') : 'test:a11y OK: ' + gates.length + ' of ' + gates.length + ' gates passed');
    return failed.length ? 1 : 0;
};

/** The charts need two samples: one draws a point, the keyboard's ArrowLeft needs one before the latest. */
export const SAMPLES_NEEDED = 2;

/** The samples of api/app/metrics (its answer as the page reads it, {data: {metrics: [...]}}) with a processor value. */
export const sampleCount = (answer: unknown): number => {
    const data = answer && typeof answer === 'object' ? (answer as { data?: { metrics?: unknown } }).data : null;
    const rows = data && Array.isArray(data.metrics) ? data.metrics : [];
    return rows.filter(row => row && typeof row === 'object' && typeof (row as { cpu?: unknown }).cpu === 'number' && isFinite((row as { cpu: number }).cpu)).length;
};

/**
 * What a gate does with the customer's views. A11Y_CUSTOMER (`mode`): "required" (a customer
 * that cannot be checked fails the gate), "skip" (not checked, on purpose) or "auto" (the default:
 * checked where the account exists; a panel without it, such as a license without customer
 * accounts, gets a warning that CI shows as an annotation, never a silent note). `exists`: whether
 * the account exists. "measure", "fail", "warn" (not measured, said loudly) or "skip".
 */
export const customerPlan = (mode: string | undefined, exists: boolean): 'measure' | 'fail' | 'warn' | 'skip' => {
    const want = (mode || 'auto').toLowerCase();
    if (want === 'skip') {
        return 'skip';
    }
    if (exists) {
        return 'measure';
    }
    return want === 'required' ? 'fail' : 'warn';
};

/**
 * Waits until api/app/metrics (`read`: its answer, as the page reads it) has `need` samples, at
 * most `ms`; the collector writes one a minute. Returns the number it found at the end.
 */
export const waitForSamples = async (
    read: () => Promise<unknown>,
    { need = SAMPLES_NEEDED, ms = 180000, every = 10000, pause = (wait: number) => new Promise<void>(done => setTimeout(done, wait)) } = {},
): Promise<number> => {
    const end = Date.now() + ms;
    for (;;) {
        const count = sampleCount(await read().catch(() => null));
        const left = end - Date.now();
        if (count >= need || left <= 0) {
            return count;
        }
        await pause(Math.min(every, left));
    }
};

/** A warning that stays visible: an annotation of the run in GitHub Actions, a marked line elsewhere. */
export const warn = (text: string, env: Record<string, string | undefined> = process.env, log: (text: string) => void = console.log) => {
    log(env.GITHUB_ACTIONS === 'true' ? '::warning title=Accessibility gates::' + text : 'WARN  ' + text);
};

if (import.meta.main) {
    const root = join(import.meta.dir, '..');
    const code = await runGates(GATES, async gate => {
        console.log('== ' + gate);
        const child = Bun.spawn([process.execPath, join(root, gate)], { cwd: root, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit', env: process.env });
        return await child.exited;
    });
    process.exit(code);
}
