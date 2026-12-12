# Закрытый стенд Taiwan Map

[Карта](https://taiwan-test.svobodadlaseti.beer/) и
[планировщик](https://taiwan-test.svobodadlaseti.beer/planning.html) используют
общую сессию с cookie на домене стенда. Логин редактора — `demo-editor`.
Первоначальный пароль хранится на VPS в `/etc/taiwan-map-test.access` с правами
0600. Владелец читает файл в своём SSH-терминале или передаёт реквизиты через
менеджер паролей. Стенд создаёт пароль при первоначальной установке.

## Действующее размещение

25 ноября 2026 года опубликована сборка `df6b808eb2a2`. С 28 ноября на
тестовом VPS работает сборка `e12f3e43a8bc`. В календаре точки
показывают только посещения и переезды. Подсказка «Создать выбор» встроена
в контур карточки. В мобильной ленте свайп сдвигает
карточку посещения до левого края, справа появляются боковые отметки.
Правый край остаётся скруглённым при раскрытии и закрытии. На каждом стыке
один разделитель. Кнопки расширяются внутри контура и возвращаются синхронно.
Исправлены медленное раскрытие, скачок при захвате карточки в глубине
ленты, фокус после закрытия деталей, поля подготовки и поведение меню.
Зона «Отмена» совпадает по размеру и позиции с кнопкой «Наверх».
Открытое модальное окно удерживает фон на месте. Шапка и закреплённый ряд
кнопок остаются у верхнего края при прокрутке до конца мобильной ленты.
Действия в «Настройках пункта» выровнены по сетке.
Стрелка между выездом и заселением проверяется 16 января 2035 года
во втором варианте, между апартаментами на Старой улице и отелем у парка.
Шапку отмечают плашка «Стенд» и пунктирный
знак, который также используется в установочных иконках PWA. Служба
`taiwan-map-test.service` включена в автозапуск и слушает
`127.0.0.1:18081`. Node берётся из
`/opt/node-v24.22.0-linux-x64/bin/node`. Исходный bundle демопоездки хранится
в `/var/backups/taiwan-map-test/original`, а копии конфигурации до подключения
домена — в `/var/backups/taiwan-map-test/ingress-original`.

Nginx принимает публичный TLS на порту 443 и маршрутизирует
`taiwan-test.svobodadlaseti.beer` по SNI на `127.0.0.1:8444`.
Caddy импортирует `/etc/caddy/taiwan-map-test.caddy` из основного Caddyfile.
Он выпускает сертификат через HTTP-01 на порту 80 и проксирует HTTPS к службе
стенда. Для очередного выпуска приложения достаточно переключить его ревизию
и перезапустить тестовую службу.

При выпуске `e12f3e43a8bc` публичная A-запись поддомена возвращала
`203.0.113.10` с ошибкой TLS. На `203.0.113.10` проверены правильный
сертификат, страницы и файлы сборки. Для доступа по имени требуется
восстановить A-запись `taiwan-test` на `203.0.113.10` в режиме DNS only.

## Ревизия и пакет

Сборка запускается через `server/index.mjs` и отдаёт статику и API с одного
origin. Пакет собирается из проверенного коммита ветки
`codex/permanent-test-stand` с зафиксированным lockfile. Команды создают
архив действующей сборки и контрольную сумму в текущем каталоге. Для нового
выпуска укажите его проверенный коммит.

```sh
rev=$(git rev-parse e12f3e43a8bc)
archive=taiwan-map-test-$rev.tar.gz
git archive --format=tar --prefix="taiwan-map-test-$rev/" "$rev" | gzip -n > "$archive"
shasum -a 256 "$archive" > "$archive.sha256"
```

## Первый запуск на VPS

DNS для `taiwan-test` — A на `203.0.113.10` в режиме DNS only у Cloudflare.
Оператор проверяет ресурсы VPS, свободный loopback-порт 18081, Node 24+ и
действующую схему подключения Caddy. У unit задан лимит памяти 192 МиБ по
шаблону рабочей службы. В командах ниже указан путь Node на текущем VPS.
Для другого согласованного домена обновите `APP_ORIGIN` в окружении и имя
сайта в прокси.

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
node=/opt/node-v24.22.0-linux-x64/bin/node
npm=$(dirname "$node")/npm
export PATH="$(dirname "$node"):$PATH"
sha256sum -c "$archive.sha256"
install -d -m 0755 "$app/releases"
mkdir -m 0755 "$release"
tar -xzf "$archive" --strip-components=1 -C "$release"
(cd "$release" && "$npm" ci --ignore-scripts)

getent passwd taiwan-map-test >/dev/null || useradd --system --user-group --home-dir "$state" --no-create-home --shell /usr/sbin/nologin taiwan-map-test
install -d -m 0700 -o taiwan-map-test -g taiwan-map-test "$state"
install -d -m 0700 "$backups"
runuser -u taiwan-map-test -- "$node" "$release/scripts/init-test-stand.mjs" "$trip"
install -m 0600 "$trip/access.txt" /etc/taiwan-map-test.access
rm "$trip/access.txt"
"$node" "$release/server/document-backup.mjs" backup "$trip/database.sqlite" "$trip/documents" "$backups/original"

ln -s "releases/$rev" "$app/current"
install -m 0600 "$release/server/test-stand/taiwan-map-test.env.example" /etc/taiwan-map-test.env
sed "s|^ExecStart=/usr/bin/node |ExecStart=$node |" "$release/server/test-stand/taiwan-map-test.service" > /etc/systemd/system/taiwan-map-test.service
chmod 0644 /etc/systemd/system/taiwan-map-test.service
systemd-analyze verify /etc/systemd/system/taiwan-map-test.service
systemctl daemon-reload
systemctl enable --now taiwan-map-test.service
curl -fsS --retry 4 --retry-connrefused http://127.0.0.1:18081/api/health
```

Перед подключением HTTPS проверьте ответ `401` без cookie на
`/api/public/data`, `/api/data`, `/api/planning?model=3` и `/api/export`.
Сохраните резервные копии Caddyfile и `/etc/nginx/nginx.conf`.
У общего Caddy согласуйте время reload с оператором. При выгрузке прежней
конфигурации Caddy по умолчанию закрывает её открытые WebSocket-соединения.
[Документация Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming).
Возьмите [шаблон хоста](../server/test-stand/taiwan-map-test.caddy). На текущем
VPS HTTPS-блок имеет адрес `https://taiwan-test.svobodadlaseti.beer:8444`,
`bind 127.0.0.1` и политику `issuer acme` с
`disable_tlsalpn_challenge`. HTTP-блок перенаправляет запросы на
`https://taiwan-test.svobodadlaseti.beer{uri}`. Подключите фрагмент через
`import /etc/caddy/taiwan-map-test.caddy`. Добавьте в существующий
`map $ssl_preread_server_name` строку
`taiwan-test.svobodadlaseti.beer 127.0.0.1:8444;`.

Проверьте полную конфигурацию Caddy через `caddy validate` и конфигурацию
Nginx через `nginx -t`. Выполните `systemctl reload caddy`, дождитесь ответа
`200` через TLS на `127.0.0.1:8444` с именем тестового домена и выполните
`systemctl reload nginx`. При сбое восстановите конфигурацию затронутого
прокси из резервной копии, проверьте и перечитайте её. После публикации
проверьте TLS с обычной проверкой сертификата и рабочие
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
node=/opt/node-v24.22.0-linux-x64/bin/node
release=$(readlink -f "$app/current")
"$node" "$release/server/document-backup.mjs" restore "$backups/original" "$state/trip-next"
chown -R taiwan-map-test:taiwan-map-test "$state/trip-next"
```

## Проверка публичного запуска

На компьютере войдите по одному адресу и перейдите на вторую страницу без
повторного входа. С телефона с выключенным Wi-Fi откройте обе страницы, войдите
с теми же реквизитами, прочитайте тестовую правку и скачайте тестовое вложение.
Повторите чтение после перезапуска службы. В приватном окне проверьте форму
входа и `401` напрямую, в том числе на URL скачивания известного файла.
Для сверки опубликованного стенда в «Подготовке» оставлена отдельная задача
«Проверка стенда · тестовый PDF» с вложением «Проверочный PDF».
На 4–9 января 2035 года пользователь подтвердил основные сценарии жилья
и возврат выезда на 7 января. При сокращении предпросмотр объединяет
даты одного жилья в одной карточке. Дальше проверяем добавление жилья в
другие варианты по
[плану приёмки](../specs/2026-11-20-manual-route-moves.md#исправление-предпросмотра-дат-жилья).
