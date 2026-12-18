// app/vendor/chess.js is a UMD build that index.html loads as a plain script, and tsconfig excludes
// app/vendor so its own JSDoc is not read. It ships no types and the brief allows no new
// dependencies, so it is declared untyped here rather than cast at each of the twenty call sites.
declare const Chess: any;
