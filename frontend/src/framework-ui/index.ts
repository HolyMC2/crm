// The piece of frappe's `@framework/ui` (`frappe/ui`, not on npm) that crm
// imports, its telemetry, vendored from the frappe `version-16` branch named
// in SOURCE.json. `@framework/ui` is a vite alias to this folder; when the
// sealed frappe pin reaches a commit that ships `ui/telemetry`, the alias
// becomes `link:../../frappe/ui` and this folder goes.
export * from './telemetry'
