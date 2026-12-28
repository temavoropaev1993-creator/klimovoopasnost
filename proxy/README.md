# Прокси канала Центра ЕДДС для Яндекс Cloud Functions

Статический сайт карты не может читать `https://max.ru/channel_eddsklim` напрямую: браузер блокирует чужой origin. Эта функция скачивает HTML канала, достаёт посты из SSR-разметки SvelteKit и отдаёт JSON с CORS.

Ответ функции:

```json
{
  "ok": true,
  "source": "https://max.ru/channel_eddsklim",
  "fetchedAt": "2026-12-28T13:41:51.738Z",
  "channel": { "title": "Центр ЕДДС", "participantsCount": 4796 },
  "posts": []
}
```

Кэш в памяти функции — 15 секунд. Зависимостей нет, нужен Node.js 18 или 20.

Разрешённые origin:

- `https://klimovo.sourcecraft.site`
- `https://temavoropaev1993-creator.github.io`
- `http://localhost:*` и `http://127.0.0.1:*`

## Развёртывание за 3 минуты (бесплатный уровень)

1. Откройте [консоль Яндекс Cloud](https://console.yandex.cloud/) и войдите в аккаунт.
2. Создайте или выберите каталог. Если Cloud Functions ещё не включены, подтвердите сервис.
3. Перейдите в **Cloud Functions → Создать функцию**.
4. Имя: `klimovo-edds-proxy`. Описание можно пропустить. Нажмите **Создать**.
5. В редакторе версии:
   - Среда выполнения: **Node.js 18** или **Node.js 20**.
   - Точка входа: `index.handler`.
   - Таймаут: `15` секунд.
   - Память: `128 МБ`.
   - Способ загрузки: **ZIP-архив** или **Редактор кода**.
6. Если выбран редактор кода, создайте файл `index.js` и вставьте содержимое `proxy/index.js` из этого репозитория. `package.json` можно взять из `proxy/package.json`.
7. Если выбран ZIP, упакуйте папку:

```bash
cd proxy
zip -r function.zip index.js package.json
```

Загрузите `function.zip`.
8. Нажмите **Сохранить изменения**, дождитесь статуса версии **Active**.
9. Откройте вкладку функции и включите **Публичная функция**, чтобы браузер карты мог вызывать её без IAM-токена.
10. Скопируйте **Ссылку для вызова**, вида `https://functions.yandexcloud.net/<id>`.
11. Проверьте в браузере: ссылка должна вернуть JSON с `"ok": true` и списком `posts`.
12. Вставьте эту ссылку в `config.js` сайта:

```js
window.KLIMOVO_CONFIG = {
  yandexApiKey: '...ключ без изменений...',
  feedUrl: 'https://functions.yandexcloud.net/<id>'
};
```

После публикации `config.js` карта переходит с демо-ленты на живые сообщения Центра ЕДДС. Пока `feedUrl` пустой, сайт остаётся в демо-режиме.

## Локальная проверка

```bash
node -e "require('./proxy/index.js').handler({httpMethod:'GET',headers:{origin:'http://localhost:8080'}}).then(r => console.log(r.statusCode, r.body.slice(0,200)))"
```

Для локального сайта удобно поднять любой HTTP-сервер и проксировать этот обработчик. Браузерный `fetch` к `http://localhost` разрешён CORS-правилами функции.
