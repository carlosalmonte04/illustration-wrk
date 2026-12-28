// Connect the saved page's signup form to the Lambda API.
(() => {
    const endpoint = "https://elevjzu8u0.execute-api.us-east-1.amazonaws.com/subscribe-email";
    const recaptchaSiteKey = "6LfkvEAuAAAAAAydK8Bo2hHl4oVfpHVnfmWTCDWs";
    const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    const submittedEmails = new Map();
    const forms = new WeakMap();
    let recaptchaApiPromise;

    function setStatus(form, message, isError = false, isWarning = false) {
        const status = form.querySelector('output, [role="status"]');
        status.textContent = message;
        status.classList.toggle("text-destructive", isError);
        status.style.color = isError || !message ? "" : isWarning ? "#684a1f" : "#31563b";
    }

    function validEmail(value) {
        const email = value.trim().toLowerCase();
        return email.length <= 255 && emailPattern.test(email) ? email : null;
    }

    function loadRecaptchaApi() {
        if (window.grecaptcha?.enterprise) {
            return new Promise((resolve) => {
                window.grecaptcha.enterprise.ready(() => resolve(window.grecaptcha.enterprise));
            });
        }

        if (!recaptchaApiPromise) {
            recaptchaApiPromise = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = "https://www.google.com/recaptcha/enterprise.js?render=explicit";
                script.async = true;
                script.defer = true;
                script.onload = () => {
                    const recaptchaApi = window.grecaptcha?.enterprise;
                    if (!recaptchaApi) {
                        recaptchaApiPromise = null;
                        reject(new Error("Google reCAPTCHA loaded without its Enterprise API."));
                        return;
                    }
                    recaptchaApi.ready(() => resolve(recaptchaApi));
                };
                script.onerror = () => {
                    script.remove();
                    recaptchaApiPromise = null;
                    reject(new Error("Google reCAPTCHA script could not be loaded."));
                };
                document.head.append(script);
            });
        }

        return recaptchaApiPromise;
    }

    function resetRecaptcha(state) {
        state.recaptchaToken = null;
        state.submit.disabled = true;
        if (state.recaptchaApi && state.widgetId !== null) {
            state.recaptchaApi.reset(state.widgetId);
        }
    }

    async function renderRecaptcha(form, state) {
        const requestId = state.requestId;
        state.widgetContainer.hidden = false;
        state.submit.disabled = true;
        state.question.textContent = "Loading Google reCAPTCHA…";

        try {
            const recaptchaApi = await loadRecaptchaApi();
            const email = validEmail(form.querySelector("#email").value);
            if (
                requestId !== state.requestId ||
                !email ||
                submittedEmails.has(email) ||
                state.widgetContainer.hidden
            ) {
                return;
            }

            state.recaptchaApi = recaptchaApi;
            if (state.widgetId !== null) {
                recaptchaApi.reset(state.widgetId);
                state.question.textContent = "Complete the Google reCAPTCHA check.";
                return;
            }

            state.widgetId = recaptchaApi.render(state.widgetContainer, {
                sitekey: recaptchaSiteKey,
                callback: (token) => {
                    const currentEmail = validEmail(form.querySelector("#email").value);
                    if (!currentEmail || submittedEmails.has(currentEmail)) {
                        return;
                    }
                    state.recaptchaToken = token;
                    state.question.textContent = "Google reCAPTCHA verified. You can join the list.";
                    state.submit.disabled = state.loading;
                    setStatus(form, "");
                },
                "expired-callback": () => {
                    state.recaptchaToken = null;
                    state.submit.disabled = true;
                    state.question.textContent = "The Google reCAPTCHA check expired. Please complete it again.";
                },
                "error-callback": () => {
                    state.recaptchaToken = null;
                    state.submit.disabled = true;
                    state.question.textContent = "Google reCAPTCHA could not load. Please try again.";
                    setStatus(form, "Google reCAPTCHA is temporarily unavailable. Please try again.", true);
                },
            });
            state.question.textContent = "Complete the Google reCAPTCHA check.";
        } catch (error) {
            if (requestId !== state.requestId) {
                return;
            }
            console.error("Unable to load Google reCAPTCHA.", {
                errorName: error?.name,
                message: error?.message,
            });
            state.question.textContent = "Google reCAPTCHA is unavailable. Please try again later.";
            setStatus(form, "Google reCAPTCHA is temporarily unavailable. Please try again.", true);
        }
    }

    function initialize(form) {
        if (forms.has(form)) {
            return;
        }

        const emailInput = form.querySelector("#email");
        const submit = form.querySelector('button[type="submit"]');
        const status = form.querySelector('output, [role="status"]');
        if (!emailInput || !submit) {
            return;
        }

        const wrapper = document.createElement("div");
        wrapper.className = "mt-4";
        wrapper.innerHTML = `
      <p id="captcha-question" class="mt-2 text-sm text-muted-foreground" data-captcha-question aria-live="polite"></p>
      <div class="mt-3" data-recaptcha-widget hidden></div>
    `;
        form.insertBefore(wrapper, status);

        const state = {
            widgetContainer: wrapper.querySelector("[data-recaptcha-widget]"),
            question: wrapper.querySelector("[data-captcha-question]"),
            submit,
            recaptchaApi: null,
            widgetId: null,
            recaptchaToken: null,
            loading: false,
            requestId: 0,
        };
        forms.set(form, state);
        state.submit.disabled = true;

        emailInput.addEventListener("input", () => {
            state.requestId += 1;
            resetRecaptcha(state);
            setStatus(form, "");
            const email = validEmail(emailInput.value);

            if (!email) {
                state.widgetContainer.hidden = true;
                return;
            }

            if (email && submittedEmails.has(email)) {
                state.widgetContainer.hidden = true;
                return;
            }

            state.widgetContainer.hidden = false;
            if (state.widgetId !== null && state.recaptchaApi) {
                state.question.textContent = "Complete the Google reCAPTCHA check.";
            } else {
                renderRecaptcha(form, state);
            }
        });

        const initialEmail = validEmail(emailInput.value);
        if (initialEmail && !submittedEmails.has(initialEmail)) {
            state.widgetContainer.hidden = false;
            renderRecaptcha(form, state);
        }
    }

    document.addEventListener("submit", async (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || !form.querySelector("#email")) {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        const state = forms.get(form);
        if (!state || state.loading) {
            return;
        }

        const email = validEmail(form.querySelector("#email").value);
        if (!email) {
            setStatus(form, "Please enter a valid email address.", true);
            form.querySelector("#email").focus();
            return;
        }
        if (submittedEmails.has(email)) {
            state.widgetContainer.hidden = true;
            state.recaptchaToken = null;
            state.submit.disabled = true;
            state.question.textContent = "This email was already submitted during this session.";
            setStatus(form, "This email has already been submitted during this session.");
            return;
        }
        if (!state.recaptchaToken) {
            setStatus(form, "Please complete the Google reCAPTCHA check.", true);
            return;
        }

        state.loading = true;
        state.submit.disabled = true;
        state.submit.textContent = "Joining…";
        setStatus(form, "");

        try {
            const response = await fetch(endpoint, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    action: "subscribe",
                    email,
                    recaptchaToken: state.recaptchaToken,
                }),
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.message || "We couldn't complete your signup.");
            }

            if (response.ok) {
                gtag("event", "conversion", {
                    send_to: "AW-18617399896/hXNqCJjwocYdENj0u61F",
                    value: 1,
                    currency: "USD"
                });
                fbq('track', 'Lead');
            }

            submittedEmails.set(email, true);
            setStatus(
                form,
                result.warning ? `${result.message} ${result.warning}` : result.message,
                false,
                Boolean(result.warning),
            );
            state.recaptchaToken = null;
            if (state.recaptchaApi && state.widgetId !== null) {
                state.recaptchaApi.reset(state.widgetId);
            }
            state.widgetContainer.hidden = true;
            state.question.textContent = "";
        } catch (error) {
            console.error("Newsletter signup failed.", error);
            setStatus(form, error.message || "We couldn't complete your signup. Please try again.", true);
            state.recaptchaToken = null;
            if (state.recaptchaApi && state.widgetId !== null) {
                state.recaptchaApi.reset(state.widgetId);
            }
            state.widgetContainer.hidden = false;
            state.question.textContent = "Please complete the Google reCAPTCHA check again.";
        } finally {
            state.loading = false;
            state.submit.disabled = !state.recaptchaToken;
            state.submit.textContent = "Join the list";
        }
    }, true);

    function initializeForms() {
        document.querySelectorAll("form").forEach(initialize);
    }

    if (document.readyState === "complete") {
        initializeForms();
    } else {
        window.addEventListener("load", initializeForms, { once: true });
    }
})();
