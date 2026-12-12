# Закрытый стенд Taiwan Map

[Карта](https://taiwan-test.svobodadlaseti.beer/) и
[планировщик](https://taiwan-test.svobodadlaseti.beer/planning.html) используют
общую сессию с cookie на домене стенда. Логин редактора — `demo-editor`.
Первоначальный пароль хранится на VPS в `/etc/taiwan-map-test.access` с правами
0600. Владелец читает файл в своём SSH-терминале или передаёт реквизиты через
менеджер паролей. Стенд создаёт пароль при первоначальной установке.

## Ревизия и пакет

Сборка запускается через `server/index.mjs` и отдаёт статику и API с одного
origin. Пакет собирается из проверенного коммита ветки
`codex/permanent-test-stand` с зафиксированным lockfile. На Mac в дереве стенда
задайте проверенную ревизию. Команды создают архив и контрольную сумму в
текущем каталоге.

```sh
rev=$(git rev-parse HEAD)
archive=taiwan-map-test-$rev.tar.gz
git archive --format=tar --prefix="taiwan-map-test-$rev/" "$rev" | gzip -n > "$archive"
shasum -a 256 "$archive" > "$archive.sha256"
```

## Первый запуск на VPS

DNS для `taiwan-test` — A на `203.0.113.10` в режиме DNS only у Cloudflare.
Оператор проверяет ресурсы VPS, свободный loopback-порт 18081, Node 24+ и
действующую схему подключения Caddy. У unit задан лимит памяти 192 MiB по
шаблону рабочей службы. Если путь к Node отличается, укажите его в unit и
командах ниже. Для другого согласованного домена обновите `APP_ORIGIN` в
окружении и имя сайта в файле Caddy.

В привилегированной оболочке VPS перейдите в каталог с архивом и контрольной
суммой. Вставьте полную ревизию из имени проверенного архива.

```sh
set -eu
rev=ПОЛНАЯ_РЕВИЗИЯ
archive=taiwan-map-test-$rev.tar.gz
app=/opt/taiwan-map-test
release=$app/releases/$rev
state=/var/lib/taiwan-map-test
trip=$state/trip
backups=/var/backups/taiwan-map-test
sha256sum -c "$archive.sha256"
install -d -m 0755 "$app/releases"
mkdir -m 0755 "$release"
tar -xzf "$archive" --strip-components=1 -C "$release"
(cd "$release" && npm ci --ignore-scripts)

getent passwd taiwan-map-test >/dev/null || useradd --system --user-group --shell /usr/sbin/nologin taiwan-map-test
install -d -m 0700 -o taiwan-map-test -g taiwan-map-test "$state"
install -d -m 0700 "$backups"
runuser -u taiwan-map-test -- /usr/bin/node "$release/scripts/init-test-stand.mjs" "$trip"
install -m 0600 "$trip/access.txt" /etc/taiwan-map-test.access
rm "$trip/access.txt"
/usr/bin/node "$release/server/document-backup.mjs" backup "$trip/database.sqlite" "$trip/documents" "$backups/original"

ln -s "releases/$rev" "$app/current"
install -m 0600 "$release/server/test-stand/taiwan-map-test.env.example" /etc/taiwan-map-test.env
install -m 0644 "$release/server/test-stand/taiwan-map-test.service" /etc/systemd/system/taiwan-map-test.service
systemd-analyze verify /etc/systemd/system/taiwan-map-test.service
systemctl daemon-reload
systemctl enable --now taiwan-map-test.service
curl -fsS --retry 4 --retry-connrefused http://127.0.0.1:18081/api/health
```

Перед подключением HTTPS проверьте ответ `401` без cookie на
`/api/public/data`, `/api/data`, `/api/planning?model=3` и `/api/export`.
Проверьте действующие `import` в Caddyfile и сохраните его резервную копию.
У общего Caddy согласуйте время reload с оператором. При выгрузке прежней
конфигурации Caddy по умолчанию закрывает её открытые WebSocket-соединения.
[Документация Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming).
Подключите [виртуальный хост стенда](../server/test-stand/taiwan-map-test.caddy)
через существующий каталог сайтов либо отдельным `import` в действующем
Caddyfile. Выполните `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`
для полной конфигурации, затем `systemctl reload caddy`. При сбое верните
прежний Caddyfile или уберите отдельный импорт и снова проверьте конфигурацию.
Проверьте публичный TLS с обычной проверкой сертификата и затем рабочие
[карту](https://idanpon.github.io/taiwan-map/) и
[health API](https://taiwan.svobodadlaseti.beer/api/health).

## Обновление и сброс

**Обновление.** Распакуйте проверенный архив в новый каталог
`releases/<ревизия>` и выполните `npm ci --ignore-scripts`. Создайте отдельный
проверенный bundle текущей SQLite и вложений через
`server/document-backup.mjs backup` по образцу первоначальной установки.
При изменении миграций восстановите bundle во временный каталог, примените к
копии миграции новой ревизии и проверьте SQLite и чтение файлов.
На VPS остановите тестовую службу на время переключения. Создайте
`current.next` как ссылку на новую ревизию, переключите через
`mv -Tf "$app/current.next" "$app/current"` и запустите
`systemctl start taiwan-map-test.service`. Обновление использует существующий
каталог `trip`. Проверьте чтение сохранённой записи и скачивание вложения.
Для отката кода верните предыдущую ссылку после проверки совместимости схемы.

**Сброс.** Это отдельное действие оператора. Восстановите исходный bundle в
новый каталог `trip-next` и назначьте владельца `taiwan-map-test` для всего
восстановленного каталога. Остановите `taiwan-map-test.service`, сохраните
текущий `trip` под новым именем с датой, переименуйте `trip-next` в `trip` и
запустите службу. Потребуется новый вход с исходными реквизитами. Сохранённый
каталог позволяет вернуть состояние до сброса.

```sh
/usr/bin/node "$app/current/server/document-backup.mjs" restore "$backups/original" "$state/trip-next"
chown -R taiwan-map-test:taiwan-map-test "$state/trip-next"
```

## Проверка публичного запуска

На компьютере войдите по одному адресу и перейдите на вторую страницу без
повторного входа. С телефона с выключенным Wi-Fi откройте обе страницы, войдите
с теми же реквизитами, прочитайте тестовую правку и скачайте тестовое вложение.
Повторите чтение после перезапуска службы. В приватном окне проверьте форму
входа и `401` напрямую, в том числе на URL скачивания известного файла.
Первый этап пользовательской приёмки — жильё на 4–9 января 2035 года.
