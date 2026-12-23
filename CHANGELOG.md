# Changelog

Versions follow [Semantic Versioning](https://semver.org): a fix raises the last number, a new feature the middle one, and a breaking change the first. The version is set in `package.json` and shown in the page's footer and in `/api/config`.

## 1.2.0 (2026-12-23)

- **How it works, in motion:** on the home page one red ribbon underlines a line in the job post, circles the résumé fact, asks the question, carries the answer, goes flat when something is missing, and closes into the score. It plays once when seen. Each step is a button that plays from there, and visitors who prefer reduced motion get still pictures.

## 1.1.0 (2026-12-22)

- **Request code button:** beside the access code box, it opens a LinkedIn message to the site owner and copies a ready-written request to paste. Shown only when `OWNER_LINKEDIN` is set.

## 1.0.0 (2026-12-22)

The first numbered release: everything on the live site so far.

- **Interview:** a live AI interviewer on Agora Conversational AI, by video (Anam avatar), illustration or voice only with a speaking orb. The visitor starts it after a microphone and camera check, and can refresh and rejoin.
- **Questions:** planned from the job post and résumé before the room opens, by question type. The first is about the latest organisation, and the set changes every time.
- **Video:** a 90-second, one-question trial on the site's Anam minutes, or a full interview on the visitor's own Anam key with an avatar picker.
- **Report:** summary, six assessment scores, tone and communication, sentiment, key insights, and an ideal answer per question, with a watermarked PDF.
- **Access codes:** 5, 10 or 30 minutes, allowed interviewers per code, and `/?code=...` links that fill in the code.
- **Admin page:** codes, live interviews, counters, Anam accounts and the trial avatar.
- **Site:** cookieless PostHog page analytics, with people here now and page views on the home page.
