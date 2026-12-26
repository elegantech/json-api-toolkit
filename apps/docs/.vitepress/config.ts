import { defineConfig } from 'vitepress';
import { groupIconMdPlugin, groupIconVitePlugin, localIconLoader } from 'vitepress-plugin-group-icons';

const REPOSITORY = 'https://github.com/elegantech/json-api-toolkit';

export default defineConfig({
  title: 'Elegant JSON:API Toolkit',
  description:
    'JSON:API 1.1 for TypeScript: an implementation for NestJS and TypeORM, the tools to test any JSON:API service and the framework-agnostic core under both.',
  lang: 'en-US',

  // GitHub Pages serves a project site under the name of its repository.
  base: '/json-api-toolkit/',

  srcDir: 'src',
  // Where turbo and the ignore files already expect build output and caches.
  outDir: 'dist',
  cacheDir: '.cache',

  cleanUrls: true,
  lastUpdated: true,

  // Icons on the tabs of a code group, taken from the label of each tab.
  markdown: {
    config(md) {
      md.use(groupIconMdPlugin, { titleBar: { includeSnippet: true } });
    },
  },
  vite: {
    plugins: [
      groupIconVitePlugin({
        // No icon collection has nub: this is its own mark, as its website serves it.
        customIcon: { nub: localIconLoader(import.meta.url, './theme/icons/nub.svg') },
      }),
    ],
  },

  themeConfig: {
    // Menus over the one sidebar: where to begin, each package, and what is not about using them.
    nav: [
      {
        text: 'Guide',
        activeMatch: '^/guide/',
        items: [
          { text: 'What is the toolkit?', link: '/guide/what-is-the-toolkit' },
          { text: 'Getting started', link: '/nestjs/getting-started' },
          { text: 'Your first test', link: '/testing/getting-started' },
        ],
      },
      {
        text: 'Packages',
        activeMatch: '^/(nestjs|testing|core)/',
        items: [
          { text: 'NestJS', link: '/nestjs/' },
          { text: 'Testing', link: '/testing/' },
          { text: 'Core', link: '/core/' },
        ],
      },
      {
        text: 'Resources',
        activeMatch: '^/contributing/',
        items: [
          {
            text: 'Contributing',
            items: [
              { text: 'Writing the documentation', link: '/contributing/writing-docs' },
              { text: 'Contributing guide', link: `${REPOSITORY}/blob/main/CONTRIBUTING.md` },
            ],
          },
          {
            text: 'Project',
            items: [
              { text: 'Known issues', link: '/nestjs/known-issues' },
              { text: 'Releases', link: `${REPOSITORY}/releases` },
              { text: 'Conformance roadmap', link: `${REPOSITORY}/milestone/1` },
            ],
          },
          {
            text: 'JSON:API',
            items: [{ text: 'Specification', link: 'https://jsonapi.org/format/1.1/' }],
          },
        ],
      },
    ],

    // One sidebar for the whole site: whoever uses one package uses the three. A group is open while it holds the
    // page being read, so only the first two start open.
    sidebar: [
      {
        text: 'Introduction',
        collapsed: false,
        items: [
          { text: 'What is the toolkit?', link: '/guide/what-is-the-toolkit' },
          { text: 'Getting started', link: '/nestjs/getting-started' },
        ],
      },
      {
        text: 'NestJS',
        collapsed: false,
        items: [
          { text: 'NestJS overview', link: '/nestjs/' },
          { text: 'Resources', link: '/nestjs/resources' },
          { text: 'Routes', link: '/nestjs/routes' },
          {
            text: 'Reading',
            collapsed: true,
            items: [
              { text: 'Query parameters', link: '/nestjs/query-parameters' },
              { text: 'Filtering', link: '/nestjs/filtering' },
              { text: 'Scoping collections', link: '/nestjs/scoping-collections' },
            ],
          },
          {
            text: 'Writing',
            collapsed: true,
            items: [
              { text: 'Writing resources', link: '/nestjs/writing-resources' },
              { text: 'Field access', link: '/nestjs/field-access' },
              { text: 'Validation', link: '/nestjs/validation' },
            ],
          },
          {
            text: 'Errors',
            collapsed: true,
            items: [
              { text: 'Errors at a glance', link: '/nestjs/errors' },
              { text: 'Reporting server errors', link: '/nestjs/reporting-server-errors' },
            ],
          },
          {
            text: 'Setup',
            collapsed: true,
            items: [
              { text: 'Configuring the module', link: '/nestjs/configuration' },
              { text: 'Content negotiation', link: '/nestjs/content-negotiation' },
              { text: 'Body and query parsing', link: '/nestjs/body-and-query-parsing' },
              { text: 'Documenting fields', link: '/nestjs/documenting-fields' },
              { text: 'Entry points', link: '/nestjs/entry-points' },
            ],
          },
          { text: 'Known issues', link: '/nestjs/known-issues' },
        ],
      },
      {
        text: 'Testing',
        collapsed: true,
        items: [
          { text: 'Testing overview', link: '/testing/' },
          { text: 'Your first test', link: '/testing/getting-started' },
          { text: 'Matchers', link: '/testing/matchers' },
          { text: 'Validators and assertions', link: '/testing/validators' },
          { text: 'Query strings', link: '/testing/query-strings' },
          { text: 'Supertest agent', link: '/testing/supertest-agent' },
        ],
      },
      {
        text: 'Core',
        collapsed: true,
        items: [
          { text: 'Core overview', link: '/core/' },
          { text: 'The filter dialect', link: '/core/filter-dialect' },
        ],
      },
      {
        text: 'Contributing',
        collapsed: true,
        items: [
          { text: 'Writing the documentation', link: '/contributing/writing-docs' },
          { text: 'Contributing guide', link: `${REPOSITORY}/blob/main/CONTRIBUTING.md` },
        ],
      },
    ],

    outline: [2, 3],

    externalLinkIcon: true,

    search: { provider: 'local' },

    socialLinks: [{ icon: 'github', link: REPOSITORY }],

    editLink: {
      pattern: `${REPOSITORY}/edit/main/apps/docs/src/:path`,
      text: 'Edit this page on GitHub',
    },

    footer: {
      message: 'Released under the MIT License.',
    },
  },
});
