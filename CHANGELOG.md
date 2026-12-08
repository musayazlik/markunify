# Changelog

## [2.0.0](https://github.com/musayazlik/markunify/compare/v1.2.0...v2.0.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* Markunify does not read data written by Marksync. It creates a new "Markunify" folder in Drive or WebDAV; connect every browser again, and sign in to markunify-mcp again.

### Features

* **ai:** Claude straight from Anthropic with your own API key ([18d53d5](https://github.com/musayazlik/markunify/commit/18d53d567b5a1645585d4dbcaadc6ec4826b3096)), closes [#61](https://github.com/musayazlik/markunify/issues/61)
* **ai:** connect Claude with your subscription through MCP, with a status row in Settings ([#64](https://github.com/musayazlik/markunify/issues/64)) ([483db60](https://github.com/musayazlik/markunify/commit/483db608c03c29dcdb1a6d190ad05813d782bda3))
* **ai:** organize the whole library with AI, in a bookmark language of its own ([1614bfb](https://github.com/musayazlik/markunify/commit/1614bfb5d6af931b65f91c873741ac88304f836c))
* **ai:** sturdier organize plans and one-click provider presets ([386c5c3](https://github.com/musayazlik/markunify/commit/386c5c3f24ae8d65860ce57e1c64648ff492710e))
* **mcp:** note which assistant app uses Marksync, for Settings ([933d360](https://github.com/musayazlik/markunify/commit/933d360edd84ff495c0e08c0a367c33a8df88e24))
* **mcp:** sort and name bookmarks with your Claude or ChatGPT plan ([5a4433b](https://github.com/musayazlik/markunify/commit/5a4433bb875e83be46c8934c52a495902cf17748)), closes [#58](https://github.com/musayazlik/markunify/issues/58)
* rename Marksync to Markunify ([#67](https://github.com/musayazlik/markunify/issues/67)) ([ef267d9](https://github.com/musayazlik/markunify/commit/ef267d98fa432234e082d77be004113ee2b31c54))
* sturdier AI organize, settings branding and popup polish ([4933b7d](https://github.com/musayazlik/markunify/commit/4933b7d5395122e98e6d06f22642bd84f01e41a3))
* **ui:** author byline, solid red disconnect, one field look, wider popup ([dcd8207](https://github.com/musayazlik/markunify/commit/dcd820743646c004a7f32507254834fbfe74fd27))


### Bug Fixes

* **ci:** publish the packed tarball via ./package/*.tgz so npm treats it as a file ([60c930c](https://github.com/musayazlik/markunify/commit/60c930ce21792a46b3e21685f388e8106217d7c6))
* **ci:** publish the packed tarball via ./package/*.tgz so npm treats it as a file ([cf4ef00](https://github.com/musayazlik/markunify/commit/cf4ef002a0bcc573dca7af02692887a0ea2cb25e))
* **mcp:** open the Google sign-in page with its whole address on Windows ([2fe38c5](https://github.com/musayazlik/markunify/commit/2fe38c50133b84619c9a435e683f145d95873d2a))
* **ui:** match the logo's white M and give each Settings section its own page ([f15c47d](https://github.com/musayazlik/markunify/commit/f15c47d09c41891dbcd4af1e20d716fe35ee1a27))
* **ui:** show the new Markunify logo in Settings and the popup ([20b7b26](https://github.com/musayazlik/markunify/commit/20b7b269ed66b96ec3ed9e080fcd9a1b2f0a5721))

## [1.2.0](https://github.com/musayazlik/markunify/compare/v1.1.0...v1.2.0) (2026-12-01)


### Features

* **mcp:** publish marksync-mcp to npm with the project's own Google client ([#54](https://github.com/musayazlik/markunify/issues/54)) ([347dcae](https://github.com/musayazlik/markunify/commit/347dcaefdade6f3b762ffd82f5d7a2baa7402a31)), closes [#53](https://github.com/musayazlik/markunify/issues/53)

## [1.1.0](https://github.com/musayazlik/markunify/compare/v1.0.0...v1.1.0) (2026-11-28)


### Features

* **i18n:** German translation and a language setting (English, Türkçe, Deutsch) ([#51](https://github.com/musayazlik/markunify/issues/51)) ([af5900b](https://github.com/musayazlik/markunify/commit/af5900b05a108577fa8bc99c728613a04a362302)), closes [#50](https://github.com/musayazlik/markunify/issues/50)

## [1.0.0](https://github.com/musayazlik/markunify/compare/v0.8.0...v1.0.0) (2026-11-28)


### Features

* **sync:** shared folders with family or a team ([f3798b4](https://github.com/musayazlik/markunify/commit/f3798b410deb959c81e769e2766ca999315fddd6)), closes [#19](https://github.com/musayazlik/markunify/issues/19)
* **viewer:** read-only web viewer for phones (PWA) on top of the Drive data ([c27d084](https://github.com/musayazlik/markunify/commit/c27d084b78c83e1916248fc1e0d2c8c48068c778)), closes [#18](https://github.com/musayazlik/markunify/issues/18)


### Bug Fixes

* issues found in the 1.0.0 review ([bc4fe73](https://github.com/musayazlik/markunify/commit/bc4fe737cfb33dfbfadffd32c8a9fd9d24a28740))


### Documentation

* Marksync 1.0 is stable, versions follow semantic versioning ([d22947f](https://github.com/musayazlik/markunify/commit/d22947f657837c24e0762fd67e10a1e824447528))

## [0.8.0](https://github.com/musayazlik/markunify/compare/v0.7.0...v0.8.0) (2026-11-28)


### Features

* **ai:** name bookmarks with AI, with titles you can edit before saving ([b8ff5cf](https://github.com/musayazlik/markunify/commit/b8ff5cf4e0dba2474b58f18c6d64b735cbb1b247)), closes [#40](https://github.com/musayazlik/markunify/issues/40)
* **mcp:** MCP server so AI assistants can search bookmarks and propose changes ([ed75e16](https://github.com/musayazlik/markunify/commit/ed75e16e1cc09aa923d647b53a13dcc70a3270bf)), closes [#15](https://github.com/musayazlik/markunify/issues/15)
* **storage:** sync through a WebDAV server (Nextcloud, ownCloud, NAS) instead of Google Drive ([b91fb6d](https://github.com/musayazlik/markunify/commit/b91fb6d45a55da0467beb07e420775099c23ee70)), closes [#16](https://github.com/musayazlik/markunify/issues/16)

## [0.7.0](https://github.com/musayazlik/markunify/compare/v0.6.0...v0.7.0) (2026-11-27)


### ⚠ BREAKING CHANGES

* **sync:** the sync file format is now schema 2. Marksync before 0.7 refuses it and asks to update; update Marksync in every browser.

### Features

* **popup:** rediscover forgotten bookmarks once a day or a week ([e9c9aad](https://github.com/musayazlik/markunify/commit/e9c9aad630fff04992b71c187ced84d5feed9cc6)), closes [#14](https://github.com/musayazlik/markunify/issues/14)
* **search:** search bookmarks by meaning with embeddings ([1a2ab63](https://github.com/musayazlik/markunify/commit/1a2ab632a72289b5fc05c9bbd76eaf1db10d9069)), closes [#13](https://github.com/musayazlik/markunify/issues/13)
* **sync:** keep both reorders when two browsers reorder the same folder ([198ef72](https://github.com/musayazlik/markunify/commit/198ef72e38e7b7a1cbf72eb611700cdb6d709191)), closes [#9](https://github.com/musayazlik/markunify/issues/9)

## [0.6.0](https://github.com/musayazlik/markunify/compare/v0.5.0...v0.6.0) (2026-11-27)


### Features

* **ai:** tidy up the whole library with AI suggestions you approve ([5b8598b](https://github.com/musayazlik/markunify/commit/5b8598b384ad0d2460f07e2aadfddae5323b058b)), closes [#11](https://github.com/musayazlik/markunify/issues/11)
* **tags:** tags synced between browsers, proposed by AI sorting and searchable from the popup ([6f6193f](https://github.com/musayazlik/markunify/commit/6f6193ff7d8b08a2524f5b86fa06b7c3bba6abd0)), closes [#12](https://github.com/musayazlik/markunify/issues/12)

## [0.5.0](https://github.com/musayazlik/markunify/compare/v0.4.1...v0.5.0) (2026-11-27)


### Features

* **ai:** a monthly spending cap, and the OpenRouter balance and spending in the popup ([e8fb9ff](https://github.com/musayazlik/markunify/commit/e8fb9ff11cef23a2037c5d01d5493ef0014f6c37))
* **ai:** pick the model from OpenRouter's full list, with search, free and web-research filters and prices ([e8fb9ff](https://github.com/musayazlik/markunify/commit/e8fb9ff11cef23a2037c5d01d5493ef0014f6c37))
* **ai:** sort a whole existing folder with a review-and-approve preview ([e8fb9ff](https://github.com/musayazlik/markunify/commit/e8fb9ff11cef23a2037c5d01d5493ef0014f6c37))
* **ai:** sort with your own OpenAI-compatible server or the browser's built-in model ([b547239](https://github.com/musayazlik/markunify/commit/b547239384779a773c473e77591c12abb14b4cad)), closes [#10](https://github.com/musayazlik/markunify/issues/10)
* **backups:** version history with a diff view and per-item restore ([c61ff41](https://github.com/musayazlik/markunify/commit/c61ff4112c6182d35ea202b1986d7242488ff250)), closes [#8](https://github.com/musayazlik/markunify/issues/8)
* **popup:** instant search across all bookmarks, including what AI sorting learned about each site ([e8fb9ff](https://github.com/musayazlik/markunify/commit/e8fb9ff11cef23a2037c5d01d5493ef0014f6c37))
* **sync:** optional end-to-end encryption of everything Marksync keeps in Drive ([e8fb9ff](https://github.com/musayazlik/markunify/commit/e8fb9ff11cef23a2037c5d01d5493ef0014f6c37))
* **ui:** the account address is masked on screen until clicked ([e8fb9ff](https://github.com/musayazlik/markunify/commit/e8fb9ff11cef23a2037c5d01d5493ef0014f6c37))

## [0.4.1](https://github.com/musayazlik/markunify/compare/v0.4.0...v0.4.1) (2026-11-25)


### Changes

* new Marksync logo ([c6879f3](https://github.com/musayazlik/markunify/commit/c6879f3bd7743f7b257e22cc17a23c2303cbed82))

## [0.4.0](https://github.com/musayazlik/markunify/compare/v0.3.0...v0.4.0) (2026-11-24)


### Features

* check bookmarks for dead links and offer the Wayback Machine copy ([a107e09](https://github.com/musayazlik/markunify/commit/a107e09482b334f519f145e99ae2bfc53c80e755)), closes [#7](https://github.com/musayazlik/markunify/issues/7)
* find duplicate bookmarks and keep one copy of each ([ac7d597](https://github.com/musayazlik/markunify/commit/ac7d597bd2630c8a319bfd34c713df1a7eee5647)), closes [#6](https://github.com/musayazlik/markunify/issues/6)

## [0.3.0](https://github.com/musayazlik/markunify/compare/v0.2.0...v0.3.0) (2026-11-24)


### Features

* **ai:** file bookmarks from an inbox folder with OpenRouter ([426a61c](https://github.com/musayazlik/markunify/commit/426a61cac9e58cb1738dfc4a7f902cdd03c263a6))
* **ai:** research each site on the web and describe it in the sorting log ([6fb3f3b](https://github.com/musayazlik/markunify/commit/6fb3f3b1aa7b48953b82ee93772118e3fd2246fb))
* **ui:** new look for Settings, the popup and the sorting log, with an animated sync status ([6fb3f3b](https://github.com/musayazlik/markunify/commit/6fb3f3b1aa7b48953b82ee93772118e3fd2246fb))
* **ui:** the sorting log is a timeline grouped by day, with filter counts and a route from the inbox to the new folder ([6fb3f3b](https://github.com/musayazlik/markunify/commit/6fb3f3b1aa7b48953b82ee93772118e3fd2246fb))

## [0.2.0](https://github.com/musayazlik/markunify/compare/v0.1.0...v0.2.0) (2026-11-23)


### Features

* **i18n:** English and Turkish interface ([c9154ec](https://github.com/musayazlik/markunify/commit/c9154ec1be2fe0c9d62cd11305ecc41c8ae6e29b))
* open Settings with a welcome note after the first install ([c9154ec](https://github.com/musayazlik/markunify/commit/c9154ec1be2fe0c9d62cd11305ecc41c8ae6e29b))
* **options:** show the version, linked to its release notes ([7bd78b4](https://github.com/musayazlik/markunify/commit/7bd78b4cd19ce9a2735c6fd532e6577412bd053d))
* show a badge on the toolbar icon when sync needs attention ([c9154ec](https://github.com/musayazlik/markunify/commit/c9154ec1be2fe0c9d62cd11305ecc41c8ae6e29b))


### Bug Fixes

* **auth:** keep other browsers connected when one disconnects ([9dfe354](https://github.com/musayazlik/markunify/commit/9dfe3546a91b2bfa4ffe40003cc72bd1d80a55bf))
* **options:** reload backups and browsers after connecting from the popup ([c9154ec](https://github.com/musayazlik/markunify/commit/c9154ec1be2fe0c9d62cd11305ecc41c8ae6e29b))
* Sync now no longer syncs while sync is turned off for the browser ([c9154ec](https://github.com/musayazlik/markunify/commit/c9154ec1be2fe0c9d62cd11305ecc41c8ae6e29b))

## 0.1.0 (2026-11-22)

### Features

* First release: two-way bookmark sync between Chromium browsers (Chrome, Brave, Edge, Opera and others) and Firefox through a Marksync folder in your own Google Drive
* Conflict handling per field, no duplicates when a browser with the same bookmarks connects, and a safety stop before large deletions
* Automatic and manual backups in Google Drive with one-click restore
* Import from other browsers with Marksync or from any browser's HTML export, and export to a standard HTML file
