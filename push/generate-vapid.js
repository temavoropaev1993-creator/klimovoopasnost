#!/usr/bin/env node
'use strict';

function loadWebPush() {
  try {
    return require('web-push');
  } catch (err) {
    console.error('Сначала установите зависимость: cd push && npm install');
    process.exit(1);
  }
}

const webpush = loadWebPush();
const keys = webpush.generateVAPIDKeys();

console.log('Сохраните эти ключи. Закрытый ключ нельзя класть в git и в config.js сайта.\n');
console.log('VAPID_PUBLIC_KEY=' + keys.publicKey);
console.log('VAPID_PRIVATE_KEY=' + keys.privateKey);
console.log('\nПубличный ключ можно вставить в config.js сайта:');
console.log("  vapidPublicKey: '" + keys.publicKey + "'");
console.log('\nЗакрытый ключ задайте только в переменных окружения функции Яндекс Cloud.');
