<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="color-scheme" content="light dark">
        <title>{{ config('app.name', 'Pinch API') }}</title>
        <style>
            :root { font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172136; background: #f5f7fb; }
            * { box-sizing: border-box; }
            body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 2rem; }
            main { width: min(100%, 42rem); padding: clamp(2rem, 6vw, 4rem); background: #fff; border: 1px solid #dfe6ef; border-radius: 1.5rem; box-shadow: 0 24px 70px rgb(23 33 54 / 8%); }
            header { display: flex; align-items: baseline; gap: .5rem; margin-bottom: 2.5rem; color: #253ead; }
            header strong { font-size: 1.65rem; letter-spacing: -.06em; }
            header span { font-size: .8rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
            h1 { margin: 0 0 1rem; font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.1; letter-spacing: -.05em; }
            p { max-width: 33rem; margin: 0 0 2rem; color: #53627a; line-height: 1.65; }
            code { display: inline-block; padding: .45rem .7rem; border-radius: .45rem; background: #eef2f9; color: #253ead; font-size: .85rem; }
            @media (prefers-color-scheme: dark) {
                :root { color: #f2f5fa; background: #0d1421; }
                main { background: #172136; border-color: #293750; box-shadow: none; }
                header { color: #a9b9ff; }
                p { color: #b5c0d2; }
                code { background: #263957; color: #c8d3ff; }
            }
        </style>
    </head>
    <body>
        <main>
            <header aria-label="Pinch API">
                <strong>Pinch</strong><span>API</span>
            </header>
            <h1>Build, send, and organize HTTP requests.</h1>
            <p>Pinch is the API backend for shared workspaces, saved collections, environment variables, and durable request runs.</p>
            <code>/api/v1</code>
        </main>
    </body>
</html>
