.PHONY: dev install api web

# Installe les dependances des deux apps (a refaire apres un changement de package.json)
install:
	cd api && npm install
	cd web && npm install

# Lance l'API (4000) et le site (3000) en parallele. Ctrl+C arrete les deux.
dev:
ifeq ($(wildcard api/.env),)
	$(error api/.env manquant : copier api/.env_template en api/.env et le remplir)
endif
ifeq ($(and $(wildcard api/node_modules),$(wildcard web/node_modules)),)
	$(error dependances manquantes : lancer "make install")
endif
	$(MAKE) -j2 api web

api:
	cd api && npm run dev

web:
	cd web && npm run dev
