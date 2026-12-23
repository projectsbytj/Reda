/**
 * Tells TypeScript about files that the build puts into the program.
 */

/** The contents of a file, as text. */
declare module '*?raw' {
  const text: string;
  export default text;
}

/** The full path of a file that is copied next to the program. */
declare module '*?asset' {
  const path: string;
  export default path;
}
