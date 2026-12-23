# mp_management

## Как опубликовать свой проект на GitHub с Mac

Вы создадите папку `~/vibe/mp_management`, опубликуете её в своём профиле GitHub и проверите, что можете отправлять изменения по SSH. Для практики достаточно одного файла — `README.md`. GitHub покажет его текст на главной странице проекта.

**Уже есть локальный проект с HTTPS?** [Проверьте доступ по SSH](#1-проверьте-git-и-доступ-к-github), затем [смените адрес репозитория](#как-перейти-с-https-на-ssh).

Понадобятся [аккаунт GitHub](https://github.com/) и Mac с macOS 12 или новее. Откройте **Терминал** через `⌘ Пробел`. Команды выполняйте по порядку. Если команда завершилась ошибкой, сначала разберитесь с ней в [разделе помощи](#если-что-то-пошло-не-так).

> **Работайте в своём профиле.** Вместо `YOUR_LOGIN` подставляйте свой логин GitHub. Например, для профиля `github.com/anna-dev` логин будет `anna-dev`. В адресе `git@github.com` слово `git` менять не нужно.

## 1. Проверьте Git и доступ к GitHub

```bash
git --version
```

Если macOS предложит установить инструменты разработчика, согласитесь. Если Git не найден и окно не появилось, выполните `xcode-select --install`. После установки повторите проверку. Вы должны увидеть номер версии Git.

Теперь проверьте, узнаёт ли GitHub этот Mac.

```bash
ssh -T git@github.com
```

При первом подключении SSH может показать отпечаток ключа сервера. Сравните его с [отпечатком GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints) для указанного типа ключа. Введите `yes` только при полном совпадении.

| Ответ в Терминале | Что делать |
| --- | --- |
| `Hi YOUR_LOGIN!` и сообщение об успешной авторизации | Проверьте логин и переходите к [шагу 3](#3-создайте-папку-проекта). |
| `Permission denied (publickey)` | Настройте ключ на шаге 2. |
| В приветствии чужой логин | Остановитесь и проверьте, какой аккаунт подключён. Не отправляйте файлы. |

Фраза `GitHub does not provide shell access` после успешного приветствия нормальна. Доступ к Git работает.

## 2. Настройте SSH на этом Mac

Этот шаг выполняют один раз для своего аккаунта на компьютере. Если на Mac уже настроено несколько аккаунтов GitHub, используйте [инструкцию для нескольких аккаунтов](https://docs.github.com/en/account-and-profile/how-tos/account-management/managing-multiple-accounts).

### Создайте ключ

```bash
mkdir -p ~/.ssh
ls -la ~/.ssh
```

Если уже есть файл `id_ed25519_github`, не перезаписывайте его. Если это ваш ключ GitHub и рядом есть файл `id_ed25519_github.pub`, используйте эту пару и пропустите генерацию.

```bash
ssh-keygen -t ed25519 -C "YOUR_LOGIN@github" -f ~/.ssh/id_ed25519_github
```

Придумайте пароль для ключа и введите его дважды. При вводе Терминал не показывает символы. Если видите вопрос `Overwrite (y/n)?`, ответьте `n`, чтобы сохранить существующий ключ.

| Файл | Как с ним обращаться |
| --- | --- |
| `id_ed25519_github` | Приватный ключ. Храните на Mac. Никому не отправляйте и не вставляйте в чат или репозиторий. |
| `id_ed25519_github.pub` | Публичный ключ. Его нужно добавить в настройки своего аккаунта GitHub. |

### Сохраните пароль в Связке ключей macOS

Откройте настройки SSH в редакторе Терминала.

```bash
nano ~/.ssh/config
```

Вставьте этот блок в начало файла. Если секция `Host github.com` уже есть, проверьте настройки в ней, не создавая вторую. Сохраните остальные секции.

```sshconfig
Host github.com
    HostName github.com
    User git
    IdentityFile ~/.ssh/id_ed25519_github
    IdentitiesOnly yes
    AddKeysToAgent yes
    IgnoreUnknown UseKeychain
    UseKeychain yes
```

Нажмите `Ctrl + O`, затем `Enter` для сохранения и `Ctrl + X` для выхода. Выполните команду и введите пароль ключа.

```bash
/usr/bin/ssh-add --apple-use-keychain ~/.ssh/id_ed25519_github
```

### Добавьте публичный ключ в GitHub

1. Скопируйте публичный ключ командой ниже.

   ```bash
   pbcopy < ~/.ssh/id_ed25519_github.pub
   ```

2. Откройте [GitHub → Settings → SSH and GPG keys → New SSH key](https://github.com/settings/ssh/new) в своём аккаунте.
3. В **Title** укажите название компьютера, например `MacBook`. В **Key type** выберите **Authentication Key**.
4. Вставьте содержимое буфера в **Key** с помощью `⌘ V`. Нажмите **Add SSH key** и при необходимости подтвердите вход.
5. Снова выполните `ssh -T git@github.com`. Продолжайте, когда увидите приветствие со своим логином.

## 3. Создайте папку проекта

`~` обозначает домашнюю папку. Первой командой вы создадите папку `vibe`, если её ещё нет. Второй — новую папку проекта внутри неё.

```bash
mkdir -p ~/vibe
mkdir ~/vibe/mp_management
```

Если папка уже существует, сначала проверьте её содержимое. Для проекта, который уже подключён по HTTPS, сразу перейдите к [смене адреса на SSH](#как-перейти-с-https-на-ssh).

```bash
cd ~/vibe/mp_management
pwd
```

Убедитесь, что путь заканчивается на `/vibe/mp_management`. Только в этой папке выполните следующую команду. Она включит Git для проекта и задаст имя основной ветки `main`.

```bash
git init -b main
```

## 4. Сделайте первый коммит

Коммит сохраняет версию файлов на вашем Mac. Укажите имя автора и почту для этого проекта. Они будут видны в истории публичного репозитория.

Замените оба значения в кавычках на свои. Чтобы личная почта осталась скрытой, скопируйте адрес `noreply` из [GitHub → Settings → Emails](https://github.com/settings/emails) в разделе **Keep my email addresses private**.

```bash
git config user.name "Ваше имя или псевдоним"
git config user.email "ВАШ_АДРЕС_NOREPLY"
```

В новой пустой папке создайте файл с названием проекта. Если `README.md` уже есть, пропустите команду с `printf`, чтобы не заменить его содержимое.

```bash
printf '# mp_management\n' > README.md
git add README.md
git diff --cached
```

Проверьте, что в коммит попадёт только заголовок в `README.md`. Если Терминал открыл просмотр изменений, нажмите `q` для выхода.

```bash
git commit -m "Добавить название проекта"
```

## 5. Создайте публичный репозиторий на GitHub

Откройте [форму создания репозитория](https://github.com/new) и заполните её.

| Поле | Что выбрать |
| --- | --- |
| **Owner** | Свой логин GitHub |
| **Repository name** | `mp_management` |
| **Visibility** | **Public** — файлы и история коммитов будут доступны всем |
| **Add README** | Выключено. Файл уже есть на Mac |
| **Add .gitignore** и **Add license** | Оставьте **No .gitignore** и **No license** |

Нажмите **Create repository**. На открывшейся странице в блоке **Quick setup** выберите **SSH** и скопируйте адрес. Он должен вести в ваш профиль.

## 6. Отправьте проект и проверьте результат

Вернитесь в Терминал. В первой команде используйте адрес из предыдущего шага. `origin` — короткое имя репозитория на GitHub.

```bash
git remote add origin git@github.com:YOUR_LOGIN/mp_management.git
git remote -v
```

Проверьте свой логин и название проекта в обеих строках. Отправьте первый коммит на GitHub.

```bash
git push -u origin main
git status -sb
```

Параметр `-u` связывает локальную ветку с веткой на GitHub. В следующий раз хватит команды `git push`.

**Как проверить результат**

- В Терминале видна строка `## main...origin/main` без пометок `ahead` или `behind` и без списка изменённых файлов.
- Обновите страницу репозитория на GitHub. Рядом с названием стоит **Public**, в ветке `main` видны `README.md` и ваш коммит.
- Откройте ссылку на репозиторий в приватном окне браузера без входа в GitHub. Вы должны увидеть тот же файл.

## Практика. Отправьте второе изменение

Откройте `README.md` в редакторе, добавьте под заголовком одно предложение о проекте и сохраните файл. В Терминале проверьте изменения.

```bash
cd ~/vibe/mp_management
git status
git diff README.md
```

Если видите своё предложение, сохраните новую версию и отправьте её.

```bash
git add README.md
git diff --cached
git commit -m "Добавить описание проекта"
git push
```

Обновите страницу на GitHub. Если новое предложение появилось под заголовком, вы прошли весь путь от правки на Mac до публикации.

> **Перед каждым коммитом** проверяйте `git diff --cached`. Не публикуйте пароли, токены, файлы `.env`, приватные ключи или данные клиентов. Удаление файла следующим коммитом оставляет его в истории.

## Как перейти с HTTPS на SSH

Если проект уже связан с GitHub, повторно создавать репозиторий и делать первый коммит не нужно. После проверки SSH на шаге 1 откройте папку проекта и посмотрите текущий адрес.

```bash
cd ~/vibe/mp_management
git remote -v
```

Если у `origin` стоит адрес `https://github.com/...`, замените его на SSH-адрес **того же репозитория** из меню **Code → SSH**. Подставьте свой логин.

```bash
git remote set-url origin git@github.com:YOUR_LOGIN/mp_management.git
git remote -v
git fetch origin
git status -sb
```

Если вы на ветке `main` и готовы опубликовать все локальные коммиты, выполните `git push -u origin main`. Ответ `Everything up-to-date` означает, что новых коммитов для отправки нет. Чтобы проверить отправку реального изменения, выполните задание из раздела «Практика».

## Если что-то пошло не так

| Сообщение | Что проверить |
| --- | --- |
| `Permission denied (publickey)` | Выполните `ssh-add -l`. Если ключа нет в списке, повторите команду `ssh-add` из шага 2. Проверьте, что добавили соответствующий файл `.pub` в нужный профиль. |
| `Could not open a connection to your authentication agent` | Выполните `eval "$(ssh-agent -s)"` и повторите команду `ssh-add` в том же окне. |
| `remote origin already exists` | Выполните `git remote -v`. Если указан правильный SSH-адрес, переходите к отправке. Для HTTPS используйте `git remote set-url` из раздела выше. |
| `Repository not found` | Сверьте логин и имя проекта в `git remote -v` с адресом на GitHub. Проверьте аккаунт командой `ssh -T git@github.com`. |
| `rejected` или `fetch first` | На GitHub уже есть коммиты, например автоматически созданный README. Не используйте `--force`. Склонируйте репозиторий в отдельную папку, перенесите в неё нужные изменения вручную и сделайте коммит там. |

Подробнее в документации GitHub — [создание ключа на Mac](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent), [добавление ключа в профиль](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/adding-a-new-ssh-key-to-your-github-account), [проверка SSH](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/testing-your-ssh-connection) и [публикация локального проекта](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github).
