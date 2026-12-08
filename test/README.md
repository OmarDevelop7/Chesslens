# Layout test fixture

`fixture/` is a ChessLens data directory with six sample games (Morphy's Opera game and five others), their stored analysis, and the key that opens them. It holds test data only.

Run the layout sweep (every window size from 420x560 to 1180x900, step 10):

    rm -rf /tmp/cl-gsweep && cp -r test/fixture /tmp/cl-gsweep
    node test/layout-sweep.js 9510 420 530 /tmp/out-a.json sweep   # width range, 12 widths per run
    # repeat for 540-650, 660-770, 780-890, 900-1010, 1020-1180

The sweep opens the first game in the library and checks that the board, rank labels, files, dock and buttons sit inside the window. `layout-sweep.js` reads its data directory as `/tmp/cl-g<suffix>`, so the last argument `sweep` maps to `/tmp/cl-gsweep`. `shot.js` drives the app from a JSON plan (viewport, theme, language, clicks, screenshots, crops). It needs `xvfb-run`.
