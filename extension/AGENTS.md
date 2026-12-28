# Extension change gate

Before committing or building any change under `extension/`, run:

```sh
node extension/tests/matcher.test.js
```

The command must pass before the change is committed or bundled. Also run `node --check` on changed JavaScript files.
