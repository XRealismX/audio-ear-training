/**
 * Diagnostic engine — public API.
 *
 *  - `DOMAIN_TESTS` / `getDomainSpec`: the 10 domain test specifications
 *  - `DiagnosticBattery`: adaptive orchestrator producing a `DiagnosticResult`
 *  - `recommendModules`: priority-ranked module recommendations
 */

export * from './everyday-sources';
export * from './domain-tests';
export * from './recommendations';
export * from './battery';
