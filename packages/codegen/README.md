# Powerhouse Codegen

Codegen writes the first version of Powerhouse modules and keeps a project's exports and `powerhouse.manifest.json` up to date. It is the library behind `ph init`, `ph generate` and `ph migrate`.

- **Scaffolds** document models (`defineDocumentModel`), editors, drive apps, subgraphs (the `Subgraph` class), processors, pieces and whole projects. After that, the files are yours.
- **Converts** legacy document models (a `<name>.json` specification with `gen/`) and legacy subgraphs (a class that extends `BaseSubgraph` but not `Subgraph`), for `ph migrate --document-models --subgraphs`. It doesn't generate code from a specification.

## Installation

```bash
pnpm add @powerhousedao/codegen
```

If you call `prepareLiveIndexSelectorSources` from `@powerhousedao/codegen/index-selectors` or use Codegen to load TypeScript definitions, install Vite 8 in the calling package.

```bash
pnpm add -D vite@^8
```

The Powerhouse CLI and Studio already include Vite. Static selector compilation with `compileIndexSelectors` works without it.

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Support

For support, please open an issue in the GitHub repository or contact the Powerhouse team.
