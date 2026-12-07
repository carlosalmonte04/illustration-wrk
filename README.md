# Illustration
Deployed on AWS S3 bucket with Google domain redirection.

https://carlos-almonte.com

The Lost in Translation signup page is built with the root webpack configuration and published to `/lost-in-translation` by the main-branch S3 workflow. The workflow tests the signup Lambda but only deploys static files; backend changes require a separate Lambda deployment. Production signup also depends on the reCAPTCHA site key allowing `carlos-almonte.com`.

For local testing, run `npm run preview` and open `http://localhost:8000`. This builds the site and serves `dist` as the web root, including the `/lost-in-translation/` route. Stop any other server using port 8000 first.

The signup Lambda is configured with a 20-second timeout and 256 MB memory so Google reCAPTCHA and SES requests can complete; its reCAPTCHA assessment request aborts after 10 seconds and returns a retryable service error.
