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

export default {
  meta: { name: 'toolkit' },
  rules: { 'type-parameter-prefix': typeParameterPrefix },
};
