# Уведомления на телефон (Web Push)

Сайт на GitHub Pages может присылать тревоги Центра ЕДДС на Android, даже если карта закрыта. Для этого нужна отдельная функция Яндекс Cloud и ключи VAPID. Ничего из этого репозиторий сам не публикует: шаги ниже делает владелец.

Площадка SourceCraft запрещает service worker, поэтому подписка там недоступна. Пользователю показывается ссылка на GitHub Pages.

Закрытый ключ VAPID нельзя класть в git, в `config.js` и в переписку. В клиент попадает только открытый ключ.

## Ключи VAPID

1. На компьютере с Node.js 18+ выполните:

```bash
cd push
npm install
node generate-vapid.js
```

2. Скопируйте `VAPID_PUBLIC_KEY` и `VAPID_PRIVATE_KEY`. Скрипт печатает их один раз.

## Функция в Яндекс Cloud

3. Откройте [консоль Яндекс Cloud](https://console.yandex.cloud/) и тот же каталог, где уже работают `klimovo-edds-proxy` и бакет `klimovo-edds-history`.
4. Соберите ZIP функции:

```bash
bash push/pack.sh
```

5. **Cloud Functions → Создать функцию**. Имя: `klimovo-edds-push`.
6. Создайте версию:
   - Среда: **Node.js 18** или новее.
   - Точка входа: `index.handler`.
   - Таймаут: `30` секунд.
   - Память: `256 МБ`.
   - Способ загрузки: **ZIP-архив** → `push/function.zip`.
7. Сервисный аккаунт: тот же, что у истории (`klimovo-history`), либо новый с ролями `storage.editor` на бакет и `functions.functionInvoker`.
8. Переменные окружения:
   - `HISTORY_BUCKET` = `klimovo-edds-history`
   - `HISTORY_OBJECT` = `feed.json`
   - `VAPID_PUBLIC_KEY` = открытый ключ из шага 2
   - `VAPID_PRIVATE_KEY` = закрытый ключ из шага 2
   - `VAPID_SUBJECT` = `mailto:ваш@email` или `https://temavoropaev1993-creator.github.io/klimovoopasnost/`
9. Сохраните версию, дождитесь статуса **Active**.
10. Включите **Публичная функция**, иначе браузер не сможет сохранить подписку.
11. Скопируйте ссылку вызова вида `https://functions.yandexcloud.net/<id>`. Откройте её в браузере: должен вернуться JSON с `"ok": true`. Поле `vapidPublicKey` совпадает с открытым ключом.

## Таймер

12. **Cloud Functions → Триггеры → Создать триггер**.
    - Тип: **Таймер**.
    - Cron: `* * * * ? *` (каждую минуту, UTC).
    - Функция: `klimovo-edds-push`.
    - Сервисный аккаунт: тот же, что в шаге 7.
13. Подождите 1–2 минуты. Первый запуск только запоминает текущие посты и никого не будит. Следующее новое сообщение ЕДДС уже уходит подписчикам.

История по-прежнему пишется функцией `klimovo-edds-proxy`. Пуш читает готовый `feed.json` из бакета.

## Сайт

14. В `config.js` добавьте открытый ключ и адрес функции. Ключ Яндекс.Карт не меняйте:

```js
window.KLIMOVO_CONFIG = {
  yandexApiKey: '...ключ без изменений...',
  feedUrl: 'https://functions.yandexcloud.net/d4ehghqnap306eudpa8v',
  historyUrl: 'https://storage.yandexcloud.net/klimovo-edds-history/feed.json',
  pushUrl: 'https://functions.yandexcloud.net/<id-функции-push>',
  vapidPublicKey: '<VAPID_PUBLIC_KEY>'
};
```

15. Опубликуйте сайт на GitHub Pages.

## Проверка на телефоне

16. Откройте `https://temavoropaev1993-creator.github.io/klimovoopasnost/` в Chrome или браузере Xiaomi.
17. При необходимости установите приложение: меню браузера → **Установить приложение** / **На главный экран**.
18. Нажмите 🔔 → **Уведомления на телефон** → **Все тревоги района**. Разрешите уведомления.
19. Дождитесь нового сообщения в канале Центра ЕДДС или временно опубликуйте тестовый пост. Уведомление должно прийти при закрытой карте.
20. Нажатие на уведомление открывает карту на этом сообщении.
21. Режим **Выключено** снимает подписку в браузере и на сервере.

Если уведомления не приходят: проверьте, что сайт открыт именно с GitHub Pages, разрешение выдано, таймер функции активен, а в бакете появились объекты `push/subscriptions/` и `push/state.json`.
