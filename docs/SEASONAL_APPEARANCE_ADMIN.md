# Seasonal appearance administration

Manage seasonal presentation in `/admin/settings` → **Оформление приложения**. Settings are stored as one validated `app_settings` value under `seasonal_appearance`; there is no migration.

The master switch and each effect are independent. `expiresOn` is interpreted as the end of that calendar day in Moscow (UTC+3). Missing/corrupt settings and invalid dates fail closed to OFF.

`RERAISE_WINTER_EDITION=false`, `off`, or `0` is an emergency force-OFF override and takes precedence over database settings. An unset/empty value allows admin settings to control the theme. A truthy value does not force the theme ON. After changing the container environment, recreate the app container using the approved operational procedure; environment values do not change inside an existing container. Database changes are read by the runtime endpoint and reach clients through the existing 60-second poll.

Rollback: switch off **Новогодний режим** in the admin UI and save. For emergency override, set `RERAISE_WINTER_EDITION=false` and recreate the app container. All seasonal motion is decorative, pointer-events-none, hidden from assistive technology, reduced-motion aware, and pauses while the document is hidden.
