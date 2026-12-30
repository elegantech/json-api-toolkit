// Lint rules of this repo that oxlint has no equivalent for, loaded through `jsPlugins` in
// oxlint.config.ts.

// `T` alone, or `T` followed by a PascalCase name.
const PREFIXED_TYPE_PARAMETER = /^T(?:[A-Z\d][A-Za-z\d]*)?$/;

const typeParameterPrefix = {
  meta: {
    type: 'suggestion',
    messages: { prefix: 'Name the type parameter `{{name}}` in PascalCase with the prefix `T`.' },
  },
  create: (context) => ({
    // Only declarations: the key of a mapped type and an `infer` are not parameters a caller fills in.
    'TSTypeParameterDeclaration > TSTypeParameter'(node) {
      const { name } = node.name;

      if (!PREFIXED_TYPE_PARAMETER.test(name)) {
        context.report({ node: node.name, messageId: 'prefix', data: { name } });
      }
    },
  }),
};

/**
 * The version of a `@since`: a released one, or the placeholder a release replaces with its own.
 */
const SINCE_VERSION = /^(?:\d+\.\d+\.\d+|NEXT)$/;

const TAG = /^\s*\*?\s*@(?<name>[A-Za-z]+)\s*(?<text>.*?)\s*$/;

const isDocblock = (comment) => comment.type === 'Block' && comment.value.startsWith('*');

/**
 * The tags of a docblock in the order they are written, each with the text that follows its name.
 */
const tagsOf = (comment) =>
  comment.value
    .split('\n')
    .map((line) => TAG.exec(line)?.groups)
    .filter(Boolean);

/**
 * The docblock of an exported declaration. That of a decorated class is above its decorators, which come before
 * `export`.
 */
const docblockOf = (sourceCode, node) => {
  const [decorator] = node.declaration.decorators ?? [];

  const comment = sourceCode.getCommentsBefore(decorator?.start < node.start ? decorator : node).at(-1);

  return comment && isDocblock(comment) ? comment : undefined;
};

const namesOf = (declaration) =>
  (declaration.type === 'VariableDeclaration' ? declaration.declarations : [declaration])
    .map(({ id }) => id?.name)
    .filter(Boolean);

/**
 * An exported declaration states the version that added it, or that it is internal. Only its first declaration does:
 * the signatures of an overload and a type that shares its name with a value are one thing to whoever imports it.
 */
const sinceTag = {
  meta: {
    type: 'suggestion',
    messages: {
      missing:
        'State the version that added `{{name}}` with `@since NEXT` in its docblock, or mark it `@internal` when no ' +
        'entry point exports it.',
      version: 'Write the version of `@since` as `1.2.3`, or as `NEXT` until a release replaces it.',
      added: 'The first `@since` is the version that added the declaration: it takes no description.',
      changed: 'A `@since` after the first one describes what changed in that version.',
    },
  },
  create: (context) => {
    const { sourceCode } = context;

    const named = new Set();

    return {
      Program() {
        for (const comment of sourceCode.getAllComments().filter((candidate) => isDocblock(candidate))) {
          const versions = tagsOf(comment).filter(({ name }) => name === 'since');

          for (const [index, { text }] of versions.entries()) {
            const [version, ...description] = text.split(/\s+/);

            if (!SINCE_VERSION.test(version)) {
              context.report({ loc: comment.loc, messageId: 'version' });
            } else if (index === 0 && description.length > 0) {
              context.report({ loc: comment.loc, messageId: 'added' });
            } else if (index > 0 && description.length === 0) {
              context.report({ loc: comment.loc, messageId: 'changed' });
            }
          }
        }
      },
      ExportNamedDeclaration(node) {
        const names = node.declaration ? namesOf(node.declaration).filter((name) => !named.has(name)) : [];

        if (names.length === 0) {
          return;
        }

        for (const name of names) {
          named.add(name);
        }

        const docblock = docblockOf(sourceCode, node);

        const tags = docblock ? tagsOf(docblock) : [];

        if (!tags.some(({ name }) => name === 'since' || name === 'internal')) {
          context.report({ node, messageId: 'missing', data: { name: names.join(', ') } });
        }
      },
    };
  },
};

export default {
  meta: { name: 'toolkit' },
  rules: { 'since-tag': sinceTag, 'type-parameter-prefix': typeParameterPrefix },
};
