# Что установить до первого занятия

[К плану курса](README.md) · [Как устроен бэкенд](backend.md)

**[Установить всё, создать форк и запустить проект одним промптом для Codex](README.md#один-промпт-для-codex)**

Выберите инструкцию для своей системы. Если работаете через Codex, сначала установите его и войдите в свой аккаунт. Затем скопируйте промпт ниже. Команды для самостоятельной настройки приведены рядом. Пароли, коды входа и приватные ключи вводите только в предназначенных для них окнах.

## Чек-лист

| Инструмент | Для чего нужен | Готово, если |
| --- | --- | --- |
| Браузер и [аккаунт GitHub](https://github.com/signup) | Создать копию проекта и сдать работу | Вы вошли в свой профиль и видите [общий репозиторий](https://github.com/kozlovartem76/mp_management) |
| Git и OpenSSH | Получать код и отправлять изменения | `git --version` выводит версию, `ssh -T git@github.com` приветствует вас по логину |
| Node.js **24.24.0** с npm | Запускать сервер и инструменты сборки | `node -v` выводит `v24.24.0`, `npm -v` выводит номер версии |
| pnpm **10.33.0** | Установить точно те же зависимости, что у группы | `pnpm -v` выводит `10.33.0` |
| Docker Desktop с Compose | Запустить локальную PostgreSQL 17.12 | В `docker version` есть Client и Server, работает `docker compose version` |
| [Codex](https://developers.openai.com/codex/app/) | Проходить шаги по промптам без набора команд | Можно открыть локальную папку и дать задание. Для ручного пути достаточно редактора, например [VS Code](https://code.visualstudio.com/) |

На Windows для выбранного способа запуска Docker потребуется **WSL 2**. На Mac используйте Терминал, на Windows — Git Bash, кроме отдельно отмеченных шагов PowerShell. Доступ в интернет нужен для установки, загрузки образа, GitHub и Codex.

**Что поставится автоматически.** Docker загрузит образ PostgreSQL с клиентом psql. pnpm установит TypeScript, React, Vite, Tailwind, HeroUI, Motion, Fastify, драйвер pg и Vitest. Отдельно устанавливать базу, pgAdmin, Python или GitHub CLI для старта не требуется. SellerAlert, JustGenIt и их ключи понадобятся только для [соответствующих интеграций](../services/).

<details>
<summary><strong>Промпт для Codex</strong> · Проверить и подготовить компьютер</summary>

```text
Подготовь мой компьютер к курсу mp_management. Определи ОС и архитектуру.
Проверь Git, SSH для моего GitHub, Node.js 24.24.0, npm, pnpm 10.33.0,
Docker Desktop, работающий Docker Engine и docker compose с поддержкой up --wait.
На Windows проверь WSL 2 и Linux containers. На Mac уточни тип процессора.
Установи недостающее из официальных источников там, где можешь.
Если уже есть другая версия Node, сохрани её для моих остальных проектов.
Не удаляй контейнеры, данные или SSH-ключи. При необходимости моего участия
покажи конкретный шаг для входа, установки или перезагрузки. Проверь версии
повторно и дай список «готово / осталось». Пока не создавай репозиторий.
```

</details>

## macOS

1. Откройте **Терминал** через ⌘ Пробел. Выполните `git --version`. Если macOS предложит установить инструменты разработчика, подтвердите установку. [Варианты установки Git](https://git-scm.com/install/mac).
2. Установите [Node.js 24.24.0 для Mac, файл .pkg](https://nodejs.org/dist/v24.24.0/node-v24.24.0.pkg). Если пользуетесь nvm, выполните `nvm install 24.24.0` и `nvm use 24.24.0` вместо установки пакета.
3. Откройте меню  → «Об этом Mac». Для чипов M выбирайте Apple silicon, для процессора Intel — Intel. Установите [Docker Desktop для Mac](https://docs.docker.com/desktop/setup/install/mac-install/), запустите приложение и дождитесь запуска движка.
4. Откройте новое окно Терминала. Перейдите к общей проверке ниже.

<details>
<summary><strong>Промпт для Codex</strong> · Проверить Mac</summary>

```text
Проверь на моём Mac git --version, node -v, npm -v, docker version
и docker compose version. По типу процессора выбери подходящий Docker Desktop.
Помоги установить недостающее и запустить Docker. Нужен Node.js 24.24.0.
Если macOS ждёт подтверждения установки, объясни, что нажать.
```

</details>

## Windows

1. Установите [Git for Windows](https://git-scm.com/install/windows) вместе с Git Bash и Node.js 24.24.0 для [x64](https://nodejs.org/dist/v24.24.0/node-v24.24.0-x64.msi) или [ARM64](https://nodejs.org/dist/v24.24.0/node-v24.24.0-arm64.msi). Тип системы можно посмотреть в «Параметры → Система → О системе».
2. В **PowerShell** выполните `wsl --status` и `wsl --version`. Если WSL отсутствует, откройте PowerShell от имени администратора, выполните `wsl --install` и перезагрузите компьютер. Завершите первоначальную настройку, затем выполните `wsl --update`. [Инструкция Microsoft](https://learn.microsoft.com/ru-ru/windows/wsl/install).
3. Проверьте требования к Windows и виртуализации на [странице Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/). Установите Docker Desktop, выберите WSL 2 и режим Linux containers. Запустите Docker Desktop.
4. Для следующих шагов откройте **Git Bash** в Windows. Храните код в папке пользователя Windows, например `~/vibe`. Все команды проекта выполняйте в одной среде.

<details>
<summary><strong>Промпт для Codex</strong> · Проверить Windows</summary>

```text
Проверь, что на Windows работают Git Bash, Git, SSH, Node.js 24.24.0 и npm.
Проверь WSL 2 через PowerShell, Docker Desktop с Linux containers и Compose.
Помоги установить недостающее. Если требуется перезагрузка или включение
виртуализации, объясни мой шаг. После запуска проверь доступность Docker
именно из Windows. Не смешивай установки Node и Git в Windows и Linux.
```

</details>

## Общая проверка и подключение GitHub

Если pnpm нужной версии ещё нет, [установите его через npm](https://pnpm.io/installation) и проверьте окружение.

```bash
npm install --global pnpm@10.33.0
git --version
node -v
npm -v
pnpm -v
docker version
docker compose version
```

Если на Mac npm отвечает `EACCES`, используйте менеджер версий Node в своей учётной записи или установите pnpm в пользовательский каталог. Если Docker показывает только Client, запустите Docker Desktop и дождитесь готовности Server.

Настройте SSH по **шагам 1 и 2** инструкции для [Mac](../github/macos.md) или [Windows](../github/windows.md). После приветствия с вашим логином вернитесь к [созданию форка на курсе](README.md#1-создайте-форк). Шаги создания пустого проекта в инструкции GitHub относятся к отдельному упражнению.

<details>
<summary><strong>Промпт для Codex</strong> · Закончить настройку</summary>

```text
Проверь pnpm и при необходимости установи pnpm@10.33.0 через npm.
Проверь Git и настрой SSH для моего аккаунта GitHub по шагам 1–2
инструкции для моей ОС. Используй имеющийся ключ, если он подходит.
Не показывай приватный ключ. Убедись, что GitHub приветствует меня
по моему логину. Не создавай пустой проект. Следующий шаг курса — форк.
```

</details>
