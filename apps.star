# Mochi Apps app
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

# decimal(value) -> bool: whether value is a non-empty ASCII decimal string.
# This is what .isdigit() was reached for, but isdigit() also accepts Unicode
# digit forms (Arabic-Indic "٣", Devanagari "३") that int() rejects,
# which aborts the action as a 500 instead of taking the guard's else branch.
def decimal(value):
    if not value:
        return False
    for c in value.elems():
        if c not in "0123456789":
            return False
    return True

# How long to trust a cached publisher response in action_updates (seconds).
# 5 minutes — short enough that a freshly-deployed app shows up in the badge
# soon, long enough that the badge load is a millisecond-scale DB hit instead
# of ~25 sequential P2P round-trips.
UPDATES_CACHE_TTL = 300

# Longest this one request will spend talking to publishers. A cache miss is a
# live P2P round trip, and a fresh account misses on every installed app, so an
# unbounded sweep took 12-38 seconds - measured across a single afternoon, with
# 21 installed apps. That is a page load, not a background job: the request
# returns what it managed to resolve and leaves the rest to the next call,
# which starts with the apps checked longest ago. A test on a development
# server sets another as "updates/budget" (mochi.development.value).
UPDATES_BUDGET = 5

# Most publishers asked in one mochi.remote.requests call, its own maximum.
UPDATES_STREAMS = 32

# How long a publisher's last answer is reported while it does not answer
# (seconds). Past it the app is listed as having no update: a version the
# publisher has since withdrawn must not stay on offer for ever.
UPDATES_KEPT = 7 * 86400

# development(name, default) -> value: what a test sets for name on a
# development server (mochi.development.value), so a flow changes the update
# check without rewriting this file: "updates/budget" (UPDATES_BUDGET), and
# "updates/publisher", an entity every app's versions are asked of in place
# of its publisher, so a stand-in answers them. default everywhere else, and
# on a core from before it.
def development(name, default):
	return mochi.development.value(name, default) if hasattr(mochi, "development") else default

def database_upgrade(version):
	if version == 2:
		# Drop the broadcast tables left in the app data DB when broadcast state moved
		# to the per-app system DB - stale copies mislead diagnosis.
		for table in ["sequence", "log", "acknowledged", "received"]:
			mochi.db.execute("drop table if exists " + table)
	if version == 3:
		# When each app's publisher was last asked, answered or not: checked
		# moves only on an answer, so one not answering was asked first on
		# every call.
		if not [c for c in mochi.db.table("updates_cache") if c["name"] == "attempted"]:
			mochi.db.execute("alter table updates_cache add column attempted integer not null default 0")
	if version == 4:
		# The apps this account installed from a file, the ones a later
		# upload may install a new version of.
		mochi.db.execute("create table if not exists uploads ( app text not null primary key, created integer not null )")

def database_create():
	mochi.db.execute("create table updates_cache ( app text not null primary key, data text not null, checked integer not null, attempted integer not null default 0 )")
	mochi.db.execute("create table uploads ( app text not null primary key, created integer not null )")

# Refuse on a non-200 header frame, forwarding the publisher's own status.
# A restricted app the publisher declines to describe is a policy refusal,
# not a fault here, so it must not reach the user as a 500 and the operator
# as an "action failed" log line. Returns True when it has answered.
#
# The header frame is written by the responding app's own handler, not by
# core, so it is exactly as untrusted as the body after it: .get on a
# list or a string raises, and Starlark has no try/except.
def publisher_status(a, r, fallback):
	if type(r) != "dict":
		a.error.label(500, fallback)
		return True
	status = r.get("status")
	if status == "200":
		return False
	if status == "403":
		a.error.label(403, "errors.publisher_refused")
		return True
	if status == "404":
		a.error.label(404, "errors.app_not_found")
		return True
	a.error.label(500, fallback)
	return True

# Shape test for a raw input id: could this be a publisher entity id
# (49-51 base58 characters), so publisher P2P calls make sense? Only for
# ids that may not be locally installed - classification of loaded apps
# uses the "development" flag the app APIs return.
def is_entity_id(id):
	return len(id) >= 49 and len(id) <= 51

# Format an entity id as its grouped 9-character fingerprint (aaa-bbb-ccc).
def format_fingerprint(id):
	fp = mochi.entity.fingerprint(id)
	return fp[:3] + "-" + fp[3:6] + "-" + fp[6:]

# Staged archives younger than this are left alone: one may be in flight for a
# concurrent install, and sweeping it made that install raise between its
# entity being created and its package being loaded. Anything older is an
# orphan from an aborted attempt.
PACKAGES_GRACE = 3600

# Delete leftover archives in packages/ from a file install that aborted
# partway: a failed install or package.get ends the action before its own delete
# runs. File install is the only path that stages an archive here.
def sweep_packages():
	if not mochi.file.exists("packages"):
		return
	for file in mochi.file.list("packages"):
		age = mochi.file.age("packages/" + file)
		if age != None and age > PACKAGES_GRACE:
			mochi.file.delete("packages/" + file)

# List installed apps (only Starlark apps)
def action_list(a):
	all_apps = mochi.app.list()
	installed = []
	development = []
	administrator = a.user.role == "administrator"
	# What an administrator may do to each installed app from its page:
	# remove it, and install a new version from a file when this account
	# installed it from one.
	uploads = {}
	if administrator:
		for row in mochi.db.rows("select app from uploads") or []:
			uploads[row["app"]] = True
	for app in all_apps:
		if app.get("engine") != "starlark":
			continue
		# The card shows `active`, the version core resolved for this user
		# through their own or the system preference. `latest` stays the newest
		# version on disk, so an update is judged against what the user runs
		# rather than whatever happens to be installed.
		user_preference = a.user.app.version.get(app["id"])
		if user_preference:
			app["user"] = {"track": user_preference.get("track", "")}
		if app.get("development"):
			app["fingerprint"] = ""
			development.append(app)
		else:
			app["fingerprint"] = format_fingerprint(app["id"])
			if administrator:
				app["removable"] = removable(app["id"])
				app["uploaded"] = app["id"] in uploads
			installed.append(app)

	# Check if user can install apps
	allowed = administrator or mochi.setting.get("apps_install_user") == "true"

	return {"data": {"installed": installed, "development": development, "install": {"allowed": allowed}, "administrator": administrator}}

# removable(id) -> bool: whether core can remove an installed app: a core
# that has mochi.app.remove, and an app that is neither a default app nor a
# development one. A core before mochi.app.remove answers no "default", so
# nothing is removable there.
def removable(id):
	if not hasattr(mochi.app, "remove"):
		return False
	app = mochi.app.get(id)
	return bool(app) and app.get("default") == False and not app.get("development")

# Read the user's BCP 47 language tag, or "en" if unset / anonymous
def user_language(a):
	if not a.user:
		return "en"
	preference = a.user.preference.get("language")
	if not preference:
		return "en"
	return str(preference).strip().lower()

# Get available apps from the Recommendations service that are not installed
def action_market(a):
	# Recommendations from the service, cached for an hour
	items = recommendation_list("app", user_language(a))
	if items == None:
		a.error.label(500, "errors.failed_to_connect_to_recommendations")
		return

	market = []
	for item in items:
		entity = item.get("entity", "")
		if not entity or mochi.app.get(entity):
			continue
		market.append({"id": entity, "name": item.get("name", ""), "blurb": item.get("blurb", "")})

	return {"data": {"apps": market}}

# Get information about an app from its publisher's entity
def action_information(a):
	id = a.input("id")
	if not id:
		a.error.label(400, "errors.app_id_required")
		return
	# Not a length check: this streams to the id as a publisher entity and
	# fingerprints it below, and mochi.remote.stream raises rather than
	# returning falsy on anything that is not one.
	if not mochi.text.valid(id, "entity"):
		a.error.label(400, "errors.invalid_app_id")
		return

	s = mochi.remote.stream(id, "publisher", "information", {"app": id})
	if not s:
		a.error.label(500, "errors.failed_to_connect_to_publisher")
		return
	r = s.read()
	if publisher_status(a, r, "errors.failed_to_get_app_information"):
		return

	app = s.read()
	# The stream handshake already established that the far side holds `id`,
	# so this answer is that app's own. Fingerprint the requested id and keep
	# the mismatch check as a cheap guard against a confused publisher.
	if type(app) != "dict" or app.get("id") != id:
		a.error.label(502, "errors.publisher_returned_wrong_app")
		return
	fingerprint = format_fingerprint(id)

	# The install dialog searches the tracks and reads each one's version, so
	# a frame that is no list, or an entry that is no track and version, would
	# throw there and take the page with it.
	tracks = s.read()
	if type(tracks) not in ["list", "tuple"]:
		a.error.label(502, "errors.failed_to_get_app_information")
		return
	offered = []
	for t in tracks:
		if type(t) == "dict" and type(t.get("track")) == "string" and t["track"] and type(t.get("version")) == "string" and mochi.text.valid(t["version"], "version"):
			offered.append({"track": t["track"], "version": t["version"]})

	return {"data": {"app": app, "fingerprint": fingerprint, "tracks": offered}}

# Install an app from a publisher entity
def action_install_publisher(a):
	# Check if user is allowed to install apps
	if a.user.role != "administrator":
		if mochi.setting.get("apps_install_user") != "true":
			a.error.label(403, "errors.app_installation_restricted_to_administrators")
			return

	id = a.input("id")
	version = a.input("version")
	peer = a.input("peer")
	if not id:
		a.error.label(400, "errors.app_id_required")
		return
	# mochi.app.version.download raises on anything that is not an entity id.
	if not mochi.text.valid(id, "entity"):
		a.error.label(400, "errors.invalid_app_id")
		return
	if not version:
		a.error.label(400, "errors.version_required")
		return
	if not mochi.text.valid(version, "version"):
		a.error.label(400, "errors.invalid_version_format")
		return
	if peer and not mochi.text.valid(peer, "peer") and not mochi.text.valid(peer, "entity"):
		a.error.label(400, "errors.invalid_peer_id")
		return

	# One path, listed or not. A peer selects where to ask; it cannot decide
	# what may be served, because the stream handshake makes the answering
	# host prove it holds this app's entity key before core writes a byte.
	if not mochi.app.version.download(id, version, peer):
		a.error.label(502, "errors.failed_to_download_app")
		return

	return {"data": {"installed": True, "id": id, "version": version}}

# Install an app from an uploaded zip file
def action_install_file(a):
	# Only administrators can install apps from files
	if a.user.role != "administrator":
		a.error.label(403, "errors.app_installation_restricted_to_administrators")
		return

	name = a.input("file")
	if not name:
		a.error.label(400, "errors.no_file_provided")
		return
	if not mochi.text.valid(name, "filename"):
		a.error.label(400, "errors.invalid_filename")
		return
	if not name.endswith(".zip"):
		a.error.label(400, "errors.file_must_be_a_zip_archive")
		return

	# A new version of an app this account installed from a file, as uploads
	# records: an entity made here for the purpose, where any other id would
	# put the package's code under an app someone else publishes.
	update = a.input("app", "")
	if update:
		if not mochi.text.valid(update, "entity") or not mochi.db.exists("select app from uploads where app=?", update):
			a.error.label(400, "errors.app_not_installed_from_file")
			return
		installed = mochi.app.get(update)
		if not installed or installed.get("development") or installed.get("publisher"):
			a.error.label(400, "errors.app_not_installed_from_file")
			return

	# Save the upload under a server-side name in packages/, where leftovers
	# from aborted attempts are swept on the next install.
	sweep_packages()
	file = "packages/install_" + mochi.random.alphanumeric(8) + ".zip"
	a.upload("file", file)

	# Get app info from the zip file: None for one that cannot be read
	info = mochi.app.package.get(file)
	if not info:
		mochi.file.delete(file)
		a.error.label(400, "errors.failed_to_read_app_information")
		return

	# Refuse a package core would not install before creating its entity: the
	# refusal is the uploader's problem and answers 400 with the reason, where
	# the check-only install that stood here raised - a 500 that mailed the
	# administrator - and an entity created first would be left orphaned.
	refusal = mochi.app.package.check(file)
	if refusal:
		mochi.file.delete(file)
		a.error.label(400, "errors.package_refused", reason=refusal)
		return

	# A new app is installed under a private entity named from the archive: no
	# publisher serves a package installed from a file, so a directory entry for
	# it would offer an app nobody can install. A core with
	# mochi.app.package.create makes the entity itself and deletes it when the
	# app is removed; an older one is given the entity made here, which removal
	# leaves behind.
	if update:
		entity = update
		version = mochi.app.package.install(entity, file)
	elif hasattr(mochi.app.package, "create"):
		installed = mochi.app.package.create(file)
		entity = installed["id"]
		version = installed["version"]
	else:
		entity = mochi.entity.create("app", info["name"], "private")
		if not entity:
			mochi.file.delete(file)
			a.error.label(500, "errors.failed_to_create_app_entity")
			return
		version = mochi.app.package.install(entity, file)
	mochi.file.delete(file)
	if not update:
		mochi.db.execute("insert into uploads ( app, created ) values ( ?, ? )", entity, mochi.time.now())

	return {"data": {"installed": True, "id": entity, "version": version}}

# Parse install input. Accepts three formats and returns (app, publisher):
#   mochi:app/install/<app>[?publisher=<pub>]   — the URI scheme (preferred)
#   <app>@<publisher>                            — legacy private-app shorthand
#   <app>                                        — bare app entity, directory lookup
def parse_install_input(input):
	if input.startswith("mochi:app/install/"):
		rest = input[len("mochi:app/install/"):]
		if "?" in rest:
			path, query = rest.split("?", 1)
		else:
			path, query = rest, ""
		publisher = ""
		if query:
			for part in query.split("&"):
				if part.startswith("publisher="):
					publisher = part[len("publisher="):]
		return path, publisher
	if "@" in input:
		parts = input.split("@", 1)
		return parts[0], parts[1]
	return input, ""

# Install an app from a mochi:app/install/... link, an app@publisher string, or a bare app ID
def action_install_id(a):
	if a.user.role != "administrator":
		if mochi.setting.get("apps_install_user") != "true":
			a.error.label(403, "errors.app_installation_restricted_to_administrators")
			return

	input = a.input("id")
	if not input:
		a.error.label(400, "errors.app_id_required")
		return

	id, publisher = parse_install_input(input.strip())

	# mochi.directory.get below raises on anything that is not an entity id.
	if not mochi.text.valid(id, "entity"):
		a.error.label(400, "errors.invalid_app_id")
		return
	# A publisher is a place to ask: a server peer id (52 characters, what the
	# publisher's share page hands out for a private app) or an entity id
	# whose host the directory can name. The same two forms install/publisher
	# accepts below.
	if publisher and not mochi.text.valid(publisher, "peer") and not mochi.text.valid(publisher, "entity"):
		a.error.label(400, "errors.invalid_publisher_id")
		return

	# A link may name the publisher to ask; the app entity is what answers.
	# The stream handshake requires whoever answers to prove it holds `id`,
	# so an override selects a location and can never substitute an app.
	# Without a publisher the app must be in the directory to be locatable.
	if not publisher and not mochi.directory.get(id):
		a.error.label(404, "errors.app_not_found_in_directory")
		return

	s = mochi.remote.stream(id, "publisher", "information", {"app": id}, publisher)
	if not s:
		a.error.label(500, "errors.failed_to_connect_to_publisher")
		return
	r = s.read()
	if publisher_status(a, r, "errors.failed_to_get_app_information"):
		return

	app = s.read()
	tracks = s.read()

	# Reject a publisher answering for a different app than requested: the
	# response drives the name/track shown and the version installed, and a
	# caller-supplied publisher is untrusted (see action_information).
	if type(app) != "dict" or app.get("id") != id:
		a.error.label(502, "errors.publisher_returned_wrong_app")
		return
	if type(tracks) not in ["list", "tuple"]:
		a.error.label(502, "errors.failed_to_get_app_information")
		return

	# Find version for default track
	default_track = app.get("default_track", "Production")
	if type(default_track) != "string":
		a.error.label(502, "errors.failed_to_get_app_information")
		return
	version = ""
	for t in tracks:
		if type(t) == "dict" and t.get("track") == default_track:
			version = t.get("version")
			break

	if not version:
		a.error.label(404, "errors.no_version_available_for_track", track=default_track)
		return
	# Core raises on a version that is no string or not one, a fault of the
	# publisher's answer rather than of this server.
	if type(version) != "string" or not mochi.text.valid(version, "version"):
		a.error.label(502, "errors.failed_to_get_app_information")
		return

	if not mochi.app.version.download(id, version, publisher):
		a.error.label(502, "errors.failed_to_download_app")
		return

	return {"data": {"installed": True, "id": id, "version": version, "name": app.get("name", "")}}

# True if version a is strictly newer than version b, comparing dot-separated
# numeric components left-to-right. Empty/missing b means any non-empty a is newer.
def is_newer_version(a, b):
	if not b:
		return bool(a)
	if not a:
		return False
	parts_a = a.split(".")
	parts_b = b.split(".")
	n = max(len(parts_a), len(parts_b))
	for i in range(n):
		pa = parts_a[i] if i < len(parts_a) else ""
		pb = parts_b[i] if i < len(parts_b) else ""
		na = int(pa) if decimal(pa) else 0
		nb = int(pb) if decimal(pb) else 0
		if na > nb:
			return True
		if na < nb:
			return False
	return False

# updates_stamp(app): marks app as asked now, answered or not. The stamp
# outlives an emptied answer, so the next call asks the others first.
def updates_stamp(app):
	mochi.db.execute("insert into updates_cache ( app, data, checked, attempted ) values ( ?, '', 0, ? ) on conflict ( app ) do update set attempted=excluded.attempted", app["id"], mochi.time.now())

# updates_request(app, publisher) -> dict or None: the ask for app's version,
# as mochi.remote.requests takes it: to the app's own entity, through the
# publisher it was installed from when one was named, as install and upgrade
# address it; None when neither the publisher nor the directory can place it.
def updates_request(app, publisher):
	standin = development("updates/publisher", "")
	if standin:
		return {"entity": standin, "peer": "", "service": "publisher", "event": "version", "payload": {"app": app["id"]}}
	if not publisher and not mochi.directory.get(app["id"]):
		return None  # Not in directory
	# Query publisher for version info (includes all tracks)
	return {"entity": app["id"], "peer": publisher, "service": "publisher", "event": "version", "payload": {"app": app["id"]}}

# updates_ask(requests, deadline) -> list: each request's answer as the list of
# its segments - the header, then on a 200 the body - or None where none could
# be had. mochi.remote.requests sends them together and reads every answer at
# once until the deadline; a core before it asks one at a time, a request a
# call, waiting each stream's own 30 seconds.
def updates_ask(requests, deadline):
	if hasattr(mochi.remote, "requests"):
		return mochi.remote.requests(requests, timeout=max(1, deadline - mochi.time.now()), segments=2)
	answers = []
	for r in requests:
		s = mochi.remote.stream(r["entity"], r["service"], r["event"], r["payload"], r["peer"])
		if not s:
			answers.append(None)
			continue
		header = s.read()
		answers.append([header, s.read()] if type(header) == "dict" and header.get("status") == "200" else [header])
	return answers

# updates_answer(app, header, remote) -> (dict or None, bool): the publisher's
# version answer for app, cached when well formed, or None when it cannot be
# had; and whether the publisher refused it outright - a 4xx, the app gone
# from it or restricted - when the cached answer is emptied too, as nothing
# is on offer. A 408 or 429 is the publisher busy, not a refusal.
def updates_answer(app, header, remote):
	# The header frame comes from the publisher's own handler, not from
	# core, so it is exactly as untrusted as the body.
	if type(header) != "dict":
		return (None, False)
	status = header.get("status")
	if type(status) == "string" and len(status) == 3 and status.startswith("4") and status not in ["408", "429"]:
		mochi.db.execute("update updates_cache set data='', checked=0 where app=?", app["id"])
		return (None, True)
	if status != "200":
		return (None, False)
	# This loop runs over every installed app, so one publisher answering
	# with the wrong shape must cost its own row rather than raise and 500
	# the whole update check.
	if type(remote) != "dict":
		return (None, False)
	# Cache only a well-formed response. Caching first would persist the bad
	# shape for UPDATES_CACHE_TTL and break every later check too.
	now = mochi.time.now()
	mochi.db.execute("replace into updates_cache ( app, data, checked, attempted ) values ( ?, ?, ?, ? )", app["id"], json.encode(remote), now, now)
	return (remote, False)

# Check for updates for all installed apps. Per-publisher version queries are
# cached in updates_cache for UPDATES_CACHE_TTL seconds, and what the cache does
# not cover is asked of the publishers together and bounded by UPDATES_BUDGET:
# apps past it are reported from their last answer, and successive calls
# refresh the rest oldest-first.
def action_updates(a):
	updates = []
	# None is on offer to a user who may not upgrade, so no publisher is asked
	# on their behalf.
	if not upgrade_allowed(a):
		return {"data": {"updates": updates}}
	started = mochi.time.now()
	cutoff = started - UPDATES_CACHE_TTL

	# One read rather than one per app, and it also gives the order below.
	cache = {}
	for row in mochi.db.rows("select app, data, checked, attempted from updates_cache") or []:
		cache[row["app"]] = row

	# Least-recently-asked first, so the budget always goes to the apps that
	# need it. Ordering by the app list instead would spend every request on the
	# same first few and never reach the tail; ordering by the last answer kept
	# a publisher that never answers first on every call.
	def staleness(app):
		row = cache.get(app.get("id", ""))
		return max(row["checked"], row["attempted"]) if row else 0

	all_apps = sorted(mochi.app.list(), key=staleness)

	# What each app to report needs: an answer the cache holds, or one to ask
	# its publisher for.
	entries = []
	for app in all_apps:
		if app.get("engine") != "starlark":
			continue
		if app.get("development"):
			continue  # Skip development apps

		# Get user's track preference
		user_preference = a.user.app.version.get(app["id"])
		user_track = ""
		if user_preference:
			user_track = user_preference.get("track", "")
			# Only skip if user is pinned to a specific version WITHOUT a track
			if user_preference.get("version") and not user_track:
				continue

		# Resolve publisher (used both to query and to attribute updates)
		publisher = ""
		publisher_config = app.get("publisher")
		if publisher_config:
			publisher = publisher_config.get("peer", "")

		# Try cache before talking to the publisher. A corrupt row, or one
		# written before the shape guards below existed, is no answer.
		remote = None
		stale = None
		cached = cache.get(app["id"])
		if cached:
			held = json.decode(cached["data"], None)
			if type(held) == "dict":
				if cached["checked"] >= cutoff:
					remote = held
				elif cached["checked"] >= started - UPDATES_KEPT:
					stale = held

		entries.append({"app": app, "publisher": publisher, "track": user_track, "remote": remote, "stale": stale, "refused": False})

	# Ask every publisher the cache does not answer for, within the budget.
	# Each stream's open waits on its own handshake, so a core that asks them
	# together (mochi.remote.requests) is asked a batch at a time and costs
	# about one round trip for all of them, where asking one after another
	# cost one per app. Past the budget, or when the publisher does not answer,
	# an app is reported from its last answer, up to UPDATES_KEPT old, and asked
	# again on a later call; leaving it out instead listed at most the half of
	# the updates whose publishers answered in time. A publisher refusing the
	# app outright leaves nothing on offer.
	asks = [entry for entry in entries if entry["remote"] == None]
	deadline = started + development("updates/budget", UPDATES_BUDGET)
	size = UPDATES_STREAMS if hasattr(mochi.remote, "requests") else 1
	for first in range(0, len(asks), size):
		if mochi.time.now() >= deadline:
			break
		requests = []
		asked = []
		for entry in asks[first:first + size]:
			updates_stamp(entry["app"])
			r = updates_request(entry["app"], entry["publisher"])
			if r:
				requests.append(r)
				asked.append(entry)
		# The batch's answers come back together, each read in full or not at
		# all by the deadline, so a publisher that does not answer costs the
		# others nothing; the next call asks the apps of batches not reached
		# before those that were.
		answers = updates_ask(requests, deadline) if requests else []
		for i, entry in enumerate(asked):
			answer = answers[i] or []
			header = answer[0] if len(answer) > 0 else None
			body = answer[1] if len(answer) > 1 else None
			entry["remote"], entry["refused"] = updates_answer(entry["app"], header, body)

	for entry in entries:
		app, publisher, user_track = entry["app"], entry["publisher"], entry["track"]
		remote = entry["remote"]
		if remote == None and not entry["refused"]:
			remote = entry["stale"]
		if remote == None:
			continue

		tracks = remote.get("tracks", [])
		if type(tracks) not in ["list", "tuple"]:
			tracks = []
		default_track = remote.get("default_track", "Production")

		# Determine which track to check for updates
		check_track = user_track or default_track

		# Find version for the track we're checking
		remote_version = ""
		for t in tracks:
			if type(t) != "dict":
				continue
			if t.get("track") == check_track:
				remote_version = t.get("version", "")
				break

		# Fall back to default version field if track not found in array
		if not remote_version:
			remote_version = remote.get("version", "")
		# is_newer_version splits this; a non-string version would raise.
		if type(remote_version) != "string":
			continue

		# Compare with user's active version - only report strictly newer versions
		current = app.get("active", app.get("latest"))
		if is_newer_version(remote_version, current):
			updates.append({
				"id": app["id"],
				"name": app.get("name", app["id"]),
				"current": current,
				"available": remote_version,
				"publisher": publisher
			})

	return {"data": {"updates": updates}}

# upgrade_allowed(a) -> bool: whether the user may install and upgrade apps,
# the rule core applies to a download.
def upgrade_allowed(a):
	return a.user.role == "administrator" or mochi.setting.get("apps_install_user") == "true"

# Bring a single app up to date with its publisher
def action_upgrade(a):
	if not upgrade_allowed(a):
		a.error.label(403, "errors.app_upgrades_restricted_to_administrators")
		return

	id = a.input("id")
	version = a.input("version", "")

	# mochi.directory.get and mochi.app.version.download raise on anything
	# that is not an entity id, and a development app has no publisher to
	# upgrade from.
	if not id or not mochi.text.valid(id, "entity"):
		a.error.label(400, "errors.invalid_app_id")
		return
	if version and not mochi.text.valid(version, "version"):
		a.error.label(400, "errors.invalid_version")
		return

	# Get current app to find publisher
	app = mochi.app.get(id)
	if not app:
		a.error.label(404, "errors.app_not_installed")
		return

	# An app installed by link records the publisher to ask; otherwise the
	# directory locates it. Either way the answering host must prove it holds
	# this app's entity before core installs anything.
	publisher = ""
	publisher_config = app.get("publisher")
	if publisher_config:
		publisher = publisher_config.get("peer", "")
	if not publisher and not mochi.directory.get(id):
		a.error.label(400, "errors.cannot_upgrade_publisher_unknown")
		return

	# Core asks the publisher which version each track names, installs them
	# and records the tracks, so every binding to a track follows it rather
	# than staying on the version the page names.
	if hasattr(mochi.app.version, "refresh"):
		refreshed = mochi.app.version.refresh(id)
		# A core that says what it installed answers {"answered", "installed",
		# "failed"}. The page names the version the publisher offered, its
		# default track's or the user's own track's: the upgrade failed when
		# that download did, or with none named, when any did. A newer one
		# installed in its place since the page asked is an upgrade.
		if type(refreshed) == "dict":
			failed = refreshed.get("failed") or []
			if not refreshed.get("answered") or (version and version in failed) or (not version and failed):
				a.error.label(502, "errors.failed_to_download_app")
				return
			current = mochi.app.get(id) or {}
			return {"data": {"upgraded": True, "id": id, "version": current.get("latest", "")}}
		if not refreshed:
			a.error.label(502, "errors.failed_to_download_app")
			return
		# A core answering a bool says that the publisher answered, not that
		# what it named was installed: the version the page named still not
		# held, with the app still on the version it ran before, is a download
		# that failed.
		current = mochi.app.get(id) or {}
		if version and current.get("latest", "") == app.get("latest", "") and version not in (mochi.app.version.list(id) or []):
			a.error.label(502, "errors.failed_to_download_app")
			return
		return {"data": {"upgraded": True, "id": id, "version": current.get("latest", "")}}

	# A core before mochi.app.version.refresh installs the version named.
	if not version:
		a.error.label(400, "errors.invalid_version")
		return
	if not mochi.app.version.download(id, version, publisher):
		a.error.label(502, "errors.failed_to_download_app")
		return

	return {"data": {"upgraded": True, "id": id, "version": version}}

# Search the local directory for installable apps matching a query
def action_directory_search(a):
	if a.user.role != "administrator":
		if mochi.setting.get("apps_install_user") != "true":
			a.error.label(403, "errors.app_installation_restricted_to_administrators")
			return

	query = a.input("q", "")
	if not query or len(query) < 2:
		return {"data": {"apps": []}}
	if len(query) > 100:
		a.error.label(400, "errors.search_query_too_long")
		return

	entries = mochi.directory.search("app", query, True)

	out = []
	for entry in entries:
		if mochi.app.get(entry["id"]):
			continue
		out.append({
			"id": entry["id"],
			"name": entry.get("name", ""),
			"fingerprint": entry.get("fingerprint", ""),
		})
		if len(out) >= 50:
			break

	return {"data": {"apps": out}}

# Multi-version apps support (requires Mochi 0.3+)

def action_routing(a):
	"""Get routing info: what's declared by apps, what's bound system/user level"""
	apps = mochi.app.list()
	is_admin = a.user.role == "administrator"

	# Build maps: resource -> {apps: [...], system: app_id, user: app_id}
	classes = {}
	services = {}
	paths = {}

	for app in apps:
		app_info = {"id": app["id"], "name": app["name"], "development": bool(app.get("development"))}
		for c in app.get("classes", []):
			if c not in classes:
				classes[c] = {"apps": [], "system": "", "user": ""}
			classes[c]["apps"].append(app_info)
		for s in app.get("services", []):
			if s not in services:
				services[s] = {"apps": [], "system": "", "user": ""}
			services[s]["apps"].append(app_info)
		for p in app.get("paths", []):
			if p not in paths:
				paths[p] = {"apps": [], "system": "", "user": ""}
			paths[p]["apps"].append(app_info)

	# Add system bindings (visible to all users so they know what "Default" means)
	system_classes = getattr(mochi.app, "class").list()
	system_services = mochi.app.service.list()
	system_paths = mochi.app.path.list()
	for c in classes:
		classes[c]["system"] = system_classes.get(c, "")
	for s in services:
		services[s]["system"] = system_services.get(s, "")
	for p in paths:
		paths[p]["system"] = system_paths.get(p, "")

	# Add user bindings
	user_classes = getattr(a.user.app, "class").list()
	user_services = a.user.app.service.list()
	user_paths = a.user.app.path.list()
	for c in classes:
		classes[c]["user"] = user_classes.get(c, "")
	for s in services:
		services[s]["user"] = user_services.get(s, "")
	for p in paths:
		paths[p]["user"] = user_paths.get(p, "")

	return {"data": {"classes": classes, "services": services, "paths": paths, "administrator": is_admin}}

# Require administrator role. Only the system-wide actions use this: the
# registry writes below change what every account on the server sees. Reading
# the registry and setting one's own per-user version, track or routing
# override are ordinary user acts - core gates those on apps/read and
# user/apps/* respectively, none of which is administrator-only.
def require_admin(a):
	if a.user.role != "administrator":
		a.error.label(403, "errors.administrator_access_required")
		return False
	return True

# User app preferences

def action_user_apps_app(a):
	"""Get version info for a single app"""
	app_id = a.input("app")
	if not app_id:
		a.error.label(400, "errors.missing_app_parameter")
		return

	app = mochi.app.get(app_id)
	if not app:
		a.error.label(404, "errors.app_not_found")
		return

	versions = mochi.app.version.list(app_id)
	tracks = mochi.app.track.list(app_id)

	# Core records tracks only through the administrator-only track setter, so
	# a published app has none locally and its tracks come from the publisher.
	# The update check caches that same answer in updates_cache; read it first
	# and stream only on a miss, so opening the page does not cost a P2P round
	# trip every time.
	default_track = ""
	if not tracks and is_entity_id(app_id):
		remote = None
		row = mochi.db.row("select data, checked from updates_cache where app=?", app_id)
		if row and mochi.time.now() - row["checked"] < UPDATES_CACHE_TTL:
			remote = json.decode(row["data"], None)
		if type(remote) != "dict":
			remote = None
			s = mochi.remote.stream(app_id, "publisher", "information", {})
			if s:
				r = s.read()
				# Type-checked like the frames below: the header comes from the
				# same untrusted handler they do.
				if type(r) == "dict" and r.get("status", "") == "200":
					app_info = s.read()
					publisher_tracks = s.read()
					if type(app_info) == "dict" and type(publisher_tracks) in ["list", "tuple"]:
						remote = {"default_track": app_info.get("default_track", ""), "tracks": list(publisher_tracks)}
						mochi.db.execute("replace into updates_cache ( app, data, checked ) values ( ?, ?, ? )", app_id, json.encode(remote), mochi.time.now())
		if remote:
			default_track = remote.get("default_track", "")
			if type(default_track) != "string":
				default_track = ""
			publisher_tracks = remote.get("tracks", [])
			if type(publisher_tracks) in ["list", "tuple"]:
				for t in publisher_tracks:
					if type(t) != "dict" or type(t.get("track")) != "string" or not t.get("track"):
						continue
					version = t.get("version", "")
					tracks[t["track"]] = version if type(version) == "string" else ""

	user_preference = a.user.app.version.get(app_id)

	# Check if user's track preference still exists
	track_warning = ""
	if user_preference and user_preference.get("track"):
		user_track = user_preference["track"]
		if user_track not in tracks:
			track_warning = mochi.app.label("warnings.track_no_longer_exists", track=user_track)

	result = {
		"versions": versions,
		"tracks": tracks,
		"default_track": default_track,
		"user": user_preference,
		"system": mochi.app.version.get(app_id),
		"administrator": a.user.role == "administrator",
		"track": {"warning": track_warning},
	}

	return {"data": result}

def action_user_apps_version_set(a):
	"""Set user's preferred version or track for an app"""
	app_id = a.input("app")
	version = a.input("version", "")
	track = a.input("track", "")

	if not app_id:
		a.error.label(400, "errors.missing_app_parameter")
		return
	if len(app_id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return
	if version and not mochi.text.valid(version, "version"):
		a.error.label(400, "errors.invalid_version_format")
		return
	if len(track) > 50:
		a.error.label(400, "errors.invalid_track")
		return

	# If a version is specified (either directly or via track), download it if needed
	if version and mochi.text.valid(app_id, "entity"):
		installed_versions = mochi.app.version.list(app_id)
		if version not in installed_versions:
			# Core enforces the same rule inside version.download; checking
			# here turns its aborting internal error into a labeled 403.
			if not upgrade_allowed(a):
				a.error.label(403, "errors.not_allowed_to_install_apps")
				return
			# Don't pin the user to a version the publisher couldn't deliver.
			if not mochi.app.version.download(app_id, version):
				a.error.label(502, "errors.failed_to_download_app")
				return

	a.user.app.version.set(app_id, version, track)
	return {"data": {"ok": True}}

def action_user_apps_routing_set(a):
	"""Set user's routing override for a class, service, or path"""
	routing_type = a.input("type")
	name = a.input("name")
	app_id = a.input("app", "")

	if not routing_type or not name:
		a.error.label(400, "errors.missing_type_or_name_parameter")
		return
	if len(name) > 200:
		a.error.label(400, "errors.invalid_name")
		return
	if app_id and len(app_id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return

	if routing_type == "class":
		if app_id:
			getattr(a.user.app, "class").set(name, app_id)
		else:
			getattr(a.user.app, "class").delete(name)
	elif routing_type == "service":
		if app_id:
			a.user.app.service.set(name, app_id)
		else:
			a.user.app.service.delete(name)
	elif routing_type == "path":
		if app_id:
			a.user.app.path.set(name, app_id)
		else:
			a.user.app.path.delete(name)
	else:
		a.error.label(400, "errors.invalid_routing_type")
		return

	return {"data": {"ok": True}}

# System app management (admin only)

def action_system_apps_version_set(a):
	"""Set default version or track for an app"""
	if not require_admin(a):
		return

	app_id = a.input("app")
	version = a.input("version", "")
	track = a.input("track", "")

	if not app_id:
		a.error.label(400, "errors.missing_app_parameter")
		return
	if len(app_id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return
	if version and not mochi.text.valid(version, "version"):
		a.error.label(400, "errors.invalid_version_format")
		return
	if len(track) > 50:
		a.error.label(400, "errors.invalid_track")
		return

	# mochi.app.version.set raises "app not found" rather than answering.
	if not mochi.app.get(app_id):
		a.error.label(404, "errors.app_not_found")
		return

	# If a version is specified (either directly or via track), download it if needed
	if version and mochi.text.valid(app_id, "entity"):
		installed_versions = mochi.app.version.list(app_id)
		if version not in installed_versions:
			# Don't pin the system default to a version the publisher couldn't
			# deliver - that would strand every user on a missing version.
			if not mochi.app.version.download(app_id, version):
				a.error.label(502, "errors.failed_to_download_app")
				return

	mochi.app.version.set(app_id, version, track)
	return {"data": {"ok": True}}

def action_system_apps_cleanup(a):
	"""Remove unused app versions"""
	if not require_admin(a):
		return

	removed = mochi.app.cleanup()
	return {"data": {"removed": removed}}

def action_system_apps_remove(a):
	"""Remove an installed app from the server"""
	if not require_admin(a):
		return

	id = a.input("id")
	if not id or len(id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return

	app = mochi.app.get(id)
	if not app:
		a.error.label(404, "errors.app_not_found")
		return
	# A development app is the server's own source tree, loaded again at the
	# next start, and core refuses a default app; both are answered here as
	# the request's fault rather than a raise.
	if app.get("development"):
		a.error.label(400, "errors.development_app_cannot_be_removed")
		return
	if not hasattr(mochi.app, "remove"):
		a.error.label(501, "errors.app_removal_unavailable")
		return
	if app.get("default") != False:
		a.error.label(400, "errors.default_app_cannot_be_removed")
		return

	if not mochi.app.remove(id):
		a.error.label(404, "errors.app_not_found")
		return
	mochi.db.execute("delete from uploads where app=?", id)
	mochi.db.execute("delete from updates_cache where app=?", id)
	return {"data": {"removed": True, "id": id}}

def action_system_apps_routing_set(a):
	"""Set system routing for a class, service, or path"""
	if not require_admin(a):
		return

	routing_type = a.input("type")
	name = a.input("name")
	app_id = a.input("app")

	if not routing_type or not name:
		a.error.label(400, "errors.missing_type_or_name_parameter")
		return
	if len(name) > 200:
		a.error.label(400, "errors.invalid_name")
		return
	if app_id and len(app_id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return

	if routing_type == "class":
		if app_id:
			getattr(mochi.app, "class").set(name, app_id)
		else:
			getattr(mochi.app, "class").delete(name)
	elif routing_type == "service":
		if app_id:
			mochi.app.service.set(name, app_id)
		else:
			mochi.app.service.delete(name)
	elif routing_type == "path":
		if app_id:
			mochi.app.path.set(name, app_id)
		else:
			mochi.app.path.delete(name)
	else:
		a.error.label(400, "errors.invalid_routing_type")
		return

	return {"data": {"ok": True}}

# Permissions management

def action_permissions_list(a):
	"""List permissions for an app"""
	app_id = a.input("app")
	if not app_id:
		a.error.label(400, "errors.missing_app_parameter")
		return
	if len(app_id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return

	perms = mochi.permission.list(app_id)
	return {"data": {"permissions": perms}}

def action_permissions_catalog(a):
	"""List the defined permissions this user may grant, with their translated
	names and security levels"""
	permissions = mochi.permission.catalog()
	if a.user.role != "administrator":
		permissions = [p for p in permissions if not p.get("admin")]
	return {"data": {"permissions": permissions}}

def action_permissions_set(a):
	"""Set a permission for an app (for settings page, allows restricted permissions)"""
	app_id = a.input("app")
	permission = a.input("permission")
	enabled = a.input("enabled") == "true"

	if not app_id:
		a.error.label(400, "errors.missing_app_parameter")
		return
	if len(app_id) > 51:
		a.error.label(400, "errors.invalid_app_id")
		return
	if not permission:
		a.error.label(400, "errors.missing_permission_parameter")
		return
	if len(permission) > 100:
		a.error.label(400, "errors.invalid_permission")
		return

	# Verify app exists
	if not mochi.app.get(app_id):
		a.error.label(404, "errors.app_not_found")
		return

	# Admin-only permissions require administrator role
	if mochi.permission.level(permission) == "administrator" and a.user.role != "administrator":
		a.error.label(403, "errors.this_permission_requires_administrator_role")
		return

	if enabled:
		mochi.permission.grant(app_id, permission)
		return {"data": {"status": "granted", "permission": permission}}
	else:
		mochi.permission.revoke(app_id, permission)
		return {"data": {"status": "revoked", "permission": permission}}
