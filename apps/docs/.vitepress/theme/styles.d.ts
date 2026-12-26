// Stylesheets are imported for their effect alone. One of them, `virtual:group-icons.css`, is a module the icons
// plugin serves and has no file at all, so TypeScript needs to be told that these imports exist.
declare module '*.css';
