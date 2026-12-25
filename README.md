# Beats

Type a drum tab and hear it played. Edit it while it loops.

Deployed at [rupertmckay.com](https://rupertmckay.com/beats/)

## Development

```sh
pnpm install
pnpm dev
pnpm test
```

The drum sounds are mp3 files in `audio/`. The page fetches them, so it has to be served, as `pnpm dev` does, and can't be opened straight from disk.
