"""Assina a versão "release" com a chave da Kando Kids (usado só no GitHub Actions).

A palavra-passe e o alias vêm de variáveis de ambiente (segredos do GitHub), nunca do repositório.
"""
import sys

path = sys.argv[1]
s = open(path).read()
release = """        release {
            storeFile file('kandokids-release.jks')
            storePassword System.getenv('KK_KEYSTORE_PASSWORD')
            keyAlias System.getenv('KK_KEY_ALIAS') ?: 'kandokids'
            keyPassword System.getenv('KK_KEYSTORE_PASSWORD')
        }
"""
marker = "    signingConfigs {\n"
assert marker in s, "signingConfigs não encontrado"
s = s.replace(marker, marker + release, 1)
# Na secção buildTypes.release, trocar a assinatura de teste pela da Kando Kids.
head, sep, tail = s.partition("    buildTypes {")
assert sep, "buildTypes não encontrado"
rel = tail.index("release {")
before, after = tail[:rel], tail[rel:]
after = after.replace("signingConfig signingConfigs.debug", "signingConfig signingConfigs.release", 1)
open(path, "w").write(head + sep + before + after)
