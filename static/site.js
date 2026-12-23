const trackVisit = async () => {
    await fetch(
        "https://elevjzu8u0.execute-api.us-east-1.amazonaws.com/production/track-visit",
    );
}

if (window.location.hostname !== "localhost" && !window.location.hostname.startsWith("127.") && !window.location.hostname.startsWith("dev")) {
    trackVisit().then(() => {}).catch(console.error)
}

let message = "";
const TIMEOUT = 1500;
const ALLOWED_CHARACTERS =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()_+-=[]{}|;:,.<>? ";

const sendMessageToLambda = () => {
  fetch(
    "https://elevjzu8u0.execute-api.us-east-1.amazonaws.com/production/track-visit",
    {
      method: "POST",
      body: JSON.stringify({ message: (message || "").trim() }),
    },
  ).catch(console.error);
};

window.addEventListener("keydown", (event) => {
  if (window.timeout) clearTimeout(window.timeout);
  if (event.key === "Enter") {
    // sendMessageToLambda();
    return;
  }
  if (event.key === "Backspace") {
    message = message.slice(0, -1);
    window.timeout = setTimeout(() => sendMessageToLambda(), TIMEOUT);
    return;
  }
  if (event.key === "Escape") {
    message = "";
    return;
  }
  if (ALLOWED_CHARACTERS.includes(event.key)) {
    message += event.key;
    // window.timeout = setTimeout(() => sendMessageToLambda(), TIMEOUT);
  }
});
