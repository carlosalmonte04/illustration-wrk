window.dataLayer = window.dataLayer || [];

window.dataLayer.push({
    'gtm.start': Date.now(),
    event: 'gtm.js'
});

const existingScriptElement =
    document.getElementsByTagName('script')[0];

const googleTagManagerScript =
    document.createElement('script');

googleTagManagerScript.async = true;

googleTagManagerScript.src =
    'https://www.googletagmanager.com/gtm.js?id=GTM-P4HL5SG6';

existingScriptElement.parentNode.insertBefore(
    googleTagManagerScript,
    existingScriptElement
);