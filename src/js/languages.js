/*
 * Rememberry - languages the speech model can transcribe.
 *
 * Each entry: [Whisper code, English name, BCP 47 tag for the lang attribute].
 * The list is the 99 languages of OpenAI's multilingual Whisper models.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.languages = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LIST = Object.freeze([
    ["en", "English", "en"],
    ["af", "Afrikaans", "af"],
    ["sq", "Albanian", "sq"],
    ["am", "Amharic", "am"],
    ["ar", "Arabic", "ar"],
    ["hy", "Armenian", "hy"],
    ["as", "Assamese", "as"],
    ["az", "Azerbaijani", "az"],
    ["ba", "Bashkir", "ba"],
    ["eu", "Basque", "eu"],
    ["be", "Belarusian", "be"],
    ["bn", "Bengali", "bn"],
    ["bs", "Bosnian", "bs"],
    ["br", "Breton", "br"],
    ["bg", "Bulgarian", "bg"],
    ["my", "Burmese", "my"],
    ["ca", "Catalan", "ca"],
    ["zh", "Chinese", "zh"],
    ["hr", "Croatian", "hr"],
    ["cs", "Czech", "cs"],
    ["da", "Danish", "da"],
    ["nl", "Dutch", "nl"],
    ["et", "Estonian", "et"],
    ["fo", "Faroese", "fo"],
    ["fi", "Finnish", "fi"],
    ["fr", "French", "fr"],
    ["gl", "Galician", "gl"],
    ["ka", "Georgian", "ka"],
    ["de", "German", "de"],
    ["el", "Greek", "el"],
    ["gu", "Gujarati", "gu"],
    ["ht", "Haitian Creole", "ht"],
    ["ha", "Hausa", "ha"],
    ["haw", "Hawaiian", "haw"],
    ["he", "Hebrew", "he"],
    ["hi", "Hindi", "hi"],
    ["hu", "Hungarian", "hu"],
    ["is", "Icelandic", "is"],
    ["id", "Indonesian", "id"],
    ["it", "Italian", "it"],
    ["ja", "Japanese", "ja"],
    ["jw", "Javanese", "jv"],
    ["kn", "Kannada", "kn"],
    ["kk", "Kazakh", "kk"],
    ["km", "Khmer", "km"],
    ["ko", "Korean", "ko"],
    ["lo", "Lao", "lo"],
    ["la", "Latin", "la"],
    ["lv", "Latvian", "lv"],
    ["ln", "Lingala", "ln"],
    ["lt", "Lithuanian", "lt"],
    ["lb", "Luxembourgish", "lb"],
    ["mk", "Macedonian", "mk"],
    ["mg", "Malagasy", "mg"],
    ["ms", "Malay", "ms"],
    ["ml", "Malayalam", "ml"],
    ["mt", "Maltese", "mt"],
    ["mr", "Marathi", "mr"],
    ["mn", "Mongolian", "mn"],
    ["mi", "Māori", "mi"],
    ["ne", "Nepali", "ne"],
    ["no", "Norwegian", "nb"],
    ["nn", "Norwegian Nynorsk", "nn"],
    ["oc", "Occitan", "oc"],
    ["ps", "Pashto", "ps"],
    ["fa", "Persian (Farsi)", "fa"],
    ["pl", "Polish", "pl"],
    ["pt", "Portuguese", "pt"],
    ["pa", "Punjabi", "pa"],
    ["ro", "Romanian", "ro"],
    ["ru", "Russian", "ru"],
    ["sa", "Sanskrit", "sa"],
    ["sr", "Serbian", "sr"],
    ["sn", "Shona", "sn"],
    ["sd", "Sindhi", "sd"],
    ["si", "Sinhala", "si"],
    ["sk", "Slovak", "sk"],
    ["sl", "Slovenian", "sl"],
    ["so", "Somali", "so"],
    ["es", "Spanish", "es"],
    ["su", "Sundanese", "su"],
    ["sw", "Swahili", "sw"],
    ["sv", "Swedish", "sv"],
    ["tl", "Tagalog", "tl"],
    ["tg", "Tajik", "tg"],
    ["ta", "Tamil", "ta"],
    ["tt", "Tatar", "tt"],
    ["te", "Telugu", "te"],
    ["th", "Thai", "th"],
    ["bo", "Tibetan", "bo"],
    ["tr", "Turkish", "tr"],
    ["tk", "Turkmen", "tk"],
    ["uk", "Ukrainian", "uk"],
    ["ur", "Urdu", "ur"],
    ["uz", "Uzbek", "uz"],
    ["vi", "Vietnamese", "vi"],
    ["cy", "Welsh", "cy"],
    ["yi", "Yiddish", "yi"],
    ["yo", "Yoruba", "yo"]
  ]);

  var BY_CODE = {};
  LIST.forEach(function (l) { BY_CODE[l[0]] = l; });

  function isCode(code) { return typeof code === 'string' && Object.prototype.hasOwnProperty.call(BY_CODE, code); }
  function name(code) { return isCode(code) ? BY_CODE[code][1] : 'English'; }
  function tag(code) { return isCode(code) ? BY_CODE[code][2] : 'en'; }

  return { LIST: LIST, isCode: isCode, name: name, tag: tag };
});
