# Changelog

## [0.2.0](https://github.com/DaveTron4/Bedrock-Control/compare/craftctl-v0.1.0...craftctl-v0.2.0) (2026-12-14)


### Features

* let people outside your network pair with the bot ([8b50995](https://github.com/DaveTron4/Bedrock-Control/commit/8b509958466603d57122148a508094c6186f316b))

## 0.1.0 (2026-12-14)


### Features

* **agent:** pairing, WebSocket connection and Minecraft lifecycle ([71456da](https://github.com/DaveTron4/Bedrock-Control/commit/71456dafbc61e52495194f723bae42a25e98f86d))
* **config,protocol:** whitelist and ops in config, agent event messages ([8a49dc7](https://github.com/DaveTron4/Bedrock-Control/commit/8a49dc79e37109b083c4d1f37a8f144fa58b68a3))
* **control-plane:** agent hub, pairing endpoint and core slash commands ([34a5b94](https://github.com/DaveTron4/Bedrock-Control/commit/34a5b940a4d22c2f76878eec4fd9c26508011e17))
* **db:** schema, migrations and repository for guilds, hosts and pairing ([9a4987b](https://github.com/DaveTron4/Bedrock-Control/commit/9a4987b6ef2cfec640140bbab6c90206773f8bce))
* enable RCON and expose port 25575 ([6edabbb](https://github.com/DaveTron4/Bedrock-Control/commit/6edabbb0c6b8c7d8419ef96e994e17ec7b9a0f1f))
* local MVP — self-managed host, core slash commands ([242e7fb](https://github.com/DaveTron4/Bedrock-Control/commit/242e7fbdd8148c5848ae3c1328a28ba342a3b111))
* RCON integration and Lambda Janitor ([6615da1](https://github.com/DaveTron4/Bedrock-Control/commit/6615da1cd9fbabc0fe194b9d41c422e48e458175))
* run the bot on a Raspberry Pi and let friends join through playit.gg ([807291b](https://github.com/DaveTron4/Bedrock-Control/commit/807291b697c133c63ff22fec117e3bd3866d2d24))
* run the bot on a Raspberry Pi and let friends join through playit.gg ([040e0ae](https://github.com/DaveTron4/Bedrock-Control/commit/040e0ae509428dfd29e3c2feea2eded8335a07cd))
* run the whole platform locally with Docker Compose ([9e3af38](https://github.com/DaveTron4/Bedrock-Control/commit/9e3af3866bf7d794b508173f8254deb892f65f3e))
* use bot token for janitor Discord notifications ([3c9da4f](https://github.com/DaveTron4/Bedrock-Control/commit/3c9da4f2c036ebe719d849702d37c3277d8c77a7))


### Bug Fixes

* added ports 25575 for RCON communication to docker container ([9cbc751](https://github.com/DaveTron4/Bedrock-Control/commit/9cbc751a6b05e666eee102c0b9659703d1673030))
* changed deploy.sh to have selective sudo permissions ([7feae05](https://github.com/DaveTron4/Bedrock-Control/commit/7feae056bae28d50c65ddb9b36ff1a5537878a7a))
* changed deploy.sh to have selective sudo permissions ([c5289e5](https://github.com/DaveTron4/Bedrock-Control/commit/c5289e5c6cc7cf4b9f9e054a97f320d38f6da627))
* **control-plane:** escape agent text in Discord notifications ([ee79964](https://github.com/DaveTron4/Bedrock-Control/commit/ee7996430a6f6531d542203306f28876b1ef63de))
* **control-plane:** explain a rejected Discord token instead of a stack trace ([833c215](https://github.com/DaveTron4/Bedrock-Control/commit/833c21524f1860e382858bc05cf4344aca392cc0))
* **control-plane:** explain a rejected Discord token instead of crashing with a stack trace ([98a62cc](https://github.com/DaveTron4/Bedrock-Control/commit/98a62cc17506704d7289aadb9c6bdfef4474fc45))
* Deleted unnesesary files fromt he repo and added them to the .gitignore ([f5cde51](https://github.com/DaveTron4/Bedrock-Control/commit/f5cde5173852c16772934c7ee9256314f767e106))
* **docker:** build stages run natively so arm64 images don't hang under QEMU ([d91c585](https://github.com/DaveTron4/Bedrock-Control/commit/d91c585bb34da2e6c1804728b62c5eeb64c49494))
* **docker:** build stages run natively so arm64 images don't hang under QEMU ([a3f3104](https://github.com/DaveTron4/Bedrock-Control/commit/a3f3104692ad518c2e7774bf8a6b328e8e003e03))
* edited Dockerfile to include server icon ([09596d3](https://github.com/DaveTron4/Bedrock-Control/commit/09596d3394785e340c4c22974fedd0205cb0ee4a))
* fixed an error during deploy.sh setup ([ebd0b58](https://github.com/DaveTron4/Bedrock-Control/commit/ebd0b5815459dad7d98812fc277b70e4d326e7dd))
* harden legacy bootstrap and prepare for a private repo ([0b6d722](https://github.com/DaveTron4/Bedrock-Control/commit/0b6d7222f534e8ea507198990f3e45f38ba0c2b6))
* **legacy:** use a constant format string in the bot logger ([9b384fa](https://github.com/DaveTron4/Bedrock-Control/commit/9b384fa15aad0071c515564cf70d9b085c527991))
* phase 1 security and persistence fixes ([163ee61](https://github.com/DaveTron4/Bedrock-Control/commit/163ee61b81b72adfa908397cd8f2e27b46a30e51))
* resolved merge conflic ([4795c83](https://github.com/DaveTron4/Bedrock-Control/commit/4795c8337d210952de01a6bc2c488f06f7ec3ff1))
