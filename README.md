# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## QR attendance setup

The QR attendance frontend uses these additional packages:

```bash
npm install
npm run dev
```

If you are deploying from a clean checkout, copy `.env.example` to `.env` and set your Supabase project URL and anon key. Do not commit `.env` or share it publicly.

The Supabase QR database functions must be installed before using QR attendance:
- `staff_generate_attendance_qr(uuid)` — Admin/CR QR generation
- `submit_attendance_qr_request(text)` — student scan submission
- `admin_list_attendance_verification_requests()` and `admin_review_attendance_verification_request(uuid,text,text)` — Admin-only review

The QR rotates on the server's 15-second time buckets and new scan requests are accepted only for 20 minutes from the session timestamp. Admin can review pending requests later; CR can generate QR but cannot view or review requests. Student scanning uses the device camera only; it does not offer gallery/file upload.

**Presence limitation:** a rotating QR is not proof of physical presence. Someone may still relay a currently visible QR to another person. Camera-only scanning prevents gallery upload, but cannot prevent a live QR from being shown on another device.
