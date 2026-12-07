# [@simpletarot/hooks-v2.5.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v2.4.0...@simpletarot/hooks-v2.5.0) (2026-12-07)


### Features

* **api:** intent aware single card ([#70](https://github.com/ava-collins/simple-tarot/issues/70)) ([83ab0fa](https://github.com/ava-collins/simple-tarot/commit/83ab0fadf90ac5717b56a71187d50f38cde35086))

# [@simpletarot/hooks-v2.4.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v2.3.0...@simpletarot/hooks-v2.4.0) (2026-12-05)


### Features

* **tarot:** call the API from the device and ship to TestFlight with EAS ([#69](https://github.com/ava-collins/simple-tarot/issues/69)) ([9d667ab](https://github.com/ava-collins/simple-tarot/commit/9d667abebfb6c90f1790ab2a141b549455e77c87))

# [@simpletarot/hooks-v2.3.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v2.2.0...@simpletarot/hooks-v2.3.0) (2026-12-02)


### Features

* **api|hooks|ui|tarot:** reopen a saved reading from history ([#66](https://github.com/ava-collins/simple-tarot/issues/66)) ([9a24d5c](https://github.com/ava-collins/simple-tarot/commit/9a24d5c048e5953d7f3f6dcad26a2c4db256663d))

# [@simpletarot/hooks-v2.2.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v2.1.1...@simpletarot/hooks-v2.2.0) (2026-07-21)


### Features

* **tarot:** implee=ment single card reading routes ([92e2ab5](https://github.com/ava-collins/simple-tarot/commit/92e2ab554672cf08d1a4acaf385b1f49a25c8be5))

# [@simpletarot/hooks-v2.1.1](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v2.1.0...@simpletarot/hooks-v2.1.1) (2026-07-19)


### Bug Fixes

* card name the fool is only fool ([5369486](https://github.com/ava-collins/simple-tarot/commit/536948684e7f1f5d61756a6483f1c6901d0766cd))

# [@simpletarot/hooks-v2.1.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v2.0.0...@simpletarot/hooks-v2.1.0) (2026-07-08)


### Bug Fixes

* use directives on legacy components ([62f975d](https://github.com/ava-collins/simple-tarot/commit/62f975d13102aacc38fe0b4ff072a5789cbb7c27))


### Features

* **hooks:** move rsc hook logic out of app and into packages ([1b1b69f](https://github.com/ava-collins/simple-tarot/commit/1b1b69f2ca183bd4e0460a33ba0fd40893aa2a19))

# [@simpletarot/hooks-v2.0.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v1.10.0...@simpletarot/hooks-v2.0.0) (2026-07-07)


### Features

* remove graph-api workspace and consolidate to REST API ([dfe7d7b](https://github.com/ava-collins/simple-tarot/commit/dfe7d7b84ac2897e7bf8177d037b66735865cafd))


### BREAKING CHANGES

* apps/graph-api (Apollo Server / Neo4j) removed from the monorepo. All data access now goes through apps/api REST endpoints. Apollo Client, typePolicies, and GraphQL MSW handlers removed from packages/hooks and packages/ui. Consumers that imported MobileProviders, DisplayCardNames, or typePolicies from @simpletarot/hooks or @simpletarot/ui must remove those imports.

Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>

# [@simpletarot/hooks-v1.10.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v1.9.1...@simpletarot/hooks-v1.10.0) (2026-07-01)


### Features

* **cards:** cards package with svg processor ([25d65e4](https://github.com/ava-collins/simple-tarot/commit/25d65e45866302b9329f15916d16fa5aec4c2f64))

# [@simpletarot/hooks-v1.9.1](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v1.9.0...@simpletarot/hooks-v1.9.1) (2026-06-24)


### Bug Fixes

* knip unused exports ([009b454](https://github.com/ava-collins/simple-tarot/commit/009b454c2554a80f9ab573ef83dd765c05f34b78))

# [@simpletarot/hooks-v1.9.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v1.8.0...@simpletarot/hooks-v1.9.0) (2026-06-24)


### Features

* **auth:** ui signup and signin ([b41cf13](https://github.com/ava-collins/simple-tarot/commit/b41cf1301e502e3d083ccde94054f66954aec91b))

# [@simpletarot/hooks-v1.8.0](https://github.com/ava-collins/simple-tarot/compare/@simpletarot/hooks-v1.7.0...@simpletarot/hooks-v1.8.0) (2026-05-27)


### Bug Fixes

* package name ([323e28f](https://github.com/ava-collins/simple-tarot/commit/323e28f1f5751cea022c39fbd37b66f857894f60))
* semantic release workflow ([972e48c](https://github.com/ava-collins/simple-tarot/commit/972e48c48aaa9c14df414a50a29983bfa6f350d6))


### Features

* **graph-api:** Adds cards by index query ([6d50f4f](https://github.com/ava-collins/simple-tarot/commit/6d50f4ffeabf68022013e9aba125a1ac6e673f34))
* shuffle component, test updates ([19b7f3b](https://github.com/ava-collins/simple-tarot/commit/19b7f3b53b23f2ee30b2663a1665d32032683981))
* **ui:** adds deal card component ([36f0b71](https://github.com/ava-collins/simple-tarot/commit/36f0b71686dc1cda29b40494958d73b2152a155f))

# [@simpletarot/hooks-v1.7.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.6.1...@simpletarot/hooks-v1.7.0) (2025-07-03)


### Bug Fixes

* add cardsvgs ([5007742](https://github.com/avacollins/simple-tarot/commit/50077424cd38ef92d6c7d653c8b17dfcb2369eac))


### Features

* Card component, useSVGCard and docs added ([#17](https://github.com/avacollins/simple-tarot/issues/17)) ([5a783a4](https://github.com/avacollins/simple-tarot/commit/5a783a43432c06dc43db5e36c049c5f45db466dd))

# [@simpletarot/hooks-v1.6.1](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.6.0...@simpletarot/hooks-v1.6.1) (2025-06-30)


### Bug Fixes

* add explicit build-types directive to each package to be run on root yarn build ([a7f441e](https://github.com/avacollins/simple-tarot/commit/a7f441eeddc7155ae4cee34cc42c45fd0ac59697))

# [@simpletarot/hooks-v1.6.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.5.0...@simpletarot/hooks-v1.6.0) (2025-06-26)


### Features

* new reading screen ([88f8a11](https://github.com/avacollins/simple-tarot/commit/88f8a11df3fd33ea143e316305a38e6b86dc161d))

# [@simpletarot/hooks-v1.5.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.4.0...@simpletarot/hooks-v1.5.0) (2025-06-24)


### Features

* Apollo Client Shared State ([#12](https://github.com/avacollins/simple-tarot/issues/12)) ([d4cbbf4](https://github.com/avacollins/simple-tarot/commit/d4cbbf414dbf4afc7aa77c1485bddc58e610af5d))

# [@simpletarot/hooks-v1.4.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.3.0...@simpletarot/hooks-v1.4.0) (2025-06-23)


### Features

* Adds forgot passowrd form, screen and tests ([46c621e](https://github.com/avacollins/simple-tarot/commit/46c621e0c8f01666a36903d5d3597e7dac592583))

# [@simpletarot/hooks-v1.3.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.2.0...@simpletarot/hooks-v1.3.0) (2025-06-20)


### Features

* Replace REST API with Graph API ([#10](https://github.com/avacollins/simple-tarot/issues/10)) ([37cd886](https://github.com/avacollins/simple-tarot/commit/37cd88687799fc4944c97a28775547af19f00130))

# [@simpletarot/hooks-v1.2.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.1.1...@simpletarot/hooks-v1.2.0) (2025-06-17)


### Features

* adds useLoginForm hook, LoginForm and LoginScreen components ([e0ea0d0](https://github.com/avacollins/simple-tarot/commit/e0ea0d021b7337ccc5802b721bbe2a658df6294f))

# [@simpletarot/hooks-v1.1.1](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.1.0...@simpletarot/hooks-v1.1.1) (2025-06-10)


### Bug Fixes

* closes [#6](https://github.com/avacollins/simple-tarot/issues/6) remove fetch-mock use msw to mock fetch requests ([d5be70e](https://github.com/avacollins/simple-tarot/commit/d5be70ea44a6a7d7861f98b39ba166a975c71e74))

# [@simpletarot/hooks-v1.1.0](https://github.com/avacollins/simple-tarot/compare/@simpletarot/hooks-v1.0.0...@simpletarot/hooks-v1.1.0) (2025-06-07)


### Features

* adds api node server base ([848bf08](https://github.com/avacollins/simple-tarot/commit/848bf08c6b5cfa1d3c9deafcccc8cffd27abcdc3))
* adds useAvatarImage hook and mdx docs  to Atoms/AvatarImage story ([a137043](https://github.com/avacollins/simple-tarot/commit/a137043c5c29d315d99bb46a1f10af4244d392de))

# @simpletarot/hooks-v1.0.0 (2025-06-05)


### Bug Fixes

* add pkg root for npm update storybook deps ([425971c](https://github.com/avacollins/simple-tarot/commit/425971c9593aed03b50a0ffa5adaea6361bc746a))
* update releaserc for semantic release ([7ca63ba](https://github.com/avacollins/simple-tarot/commit/7ca63ba9ef72f2db5b0791ce459f1398d90d0e21))


### Features

* useSignup hook ([9cdbe37](https://github.com/avacollins/simple-tarot/commit/9cdbe376c80eb00bd0ef595f851a72d9dfbb7304))
