## Documentation

Write in English. Start with the problem, then show how to use the runtime.
Keep the first working example in the README and put details in the integration
or development guide. Explain observable behavior and link to vendor documentation
for framework and SDK APIs. Check examples against the public exports.

## Tests

Use Given / When / Then in new and updated tests. Mark the sections with comments.

- `// Given` prepares the data and initial conditions.
- `// When` invokes the behavior under test.
- `// Then` checks the result and relevant side effects.

## Imports

Order imports by group: built-in Node.js modules, external packages, internal aliases, then relative imports. Keep the existing order within each group. Preserve the position and order of side-effect-only imports.
