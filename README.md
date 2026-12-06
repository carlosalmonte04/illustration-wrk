# Illustration
Deployed on AWS S3 bucket with Google domain redirection.

https://carlos-almonte.com

The Lost in Translation signup page is built with the root webpack configuration and published to `/lost-in-translation` by the main-branch S3 workflow. The workflow tests the signup Lambda but only deploys static files; backend changes require a separate Lambda deployment. Production signup also depends on the reCAPTCHA site key allowing `carlos-almonte.com`.
