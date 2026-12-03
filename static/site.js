import "./style.css";

fetch(
  "https://elevjzu8u0.execute-api.us-east-1.amazonaws.com/production/track-visit",
);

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
  );
};

window.addEventListener("keydown", (event) => {
  if (window.timeout) clearTimeout(window.timeout);
  if (event.key === "Enter") {
    sendMessageToLambda();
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
    window.timeout = setTimeout(() => sendMessageToLambda(), TIMEOUT);
  }
});
