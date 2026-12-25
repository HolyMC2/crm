app_name = "crm"
app_title = "CRM"
app_publisher = "Frappe Technologies Pvt. Ltd."
app_description = "Sales, customers and follow-up in one CRM"
app_email = "shariq@frappe.io"
app_license = "AGPLv3"
app_icon_url = "/assets/crm/images/logo.svg"
app_icon_title = "CRM"
app_icon_route = "/crm"

# Apps
# ------------------

# required_apps = []
add_to_apps_screen = [
	{
		"name": "crm",
		"logo": "/assets/crm/images/logo.svg",
		"title": "CRM",
		"route": "/crm",
		"has_permission": "crm.api.check_app_permission",
	}
]

get_site_info = "crm.activation.get_site_info"

export_python_type_annotations = True
require_type_annotated_api_methods = True

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/crm/css/crm.css"
# app_include_js = "/assets/crm/js/crm.js"

# include js, css files in header of web template
# web_include_css = "/assets/crm/css/crm.css"
# web_include_js = "/assets/crm/js/crm.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "crm/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
doctype_js = {
	"Quotation": "public/js/erpnext_quotation_prefill.js",
	"Sales Order": "public/js/erpnext_sales_order_customer.js",
}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# "Role": "home_page"
# }

website_route_rules = [
	{"from_route": "/crm/<path:app_path>", "to_route": "crm"},
	{"from_route": "/crm-form/<route>", "to_route": "crm_form"},
	{"from_route": "/o/<token>", "to_route": "crm_offer"},
	{"from_route": "/rate/<token>", "to_route": "crm_rating"},
]

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# "methods": "crm.utils.jinja_methods",
# "filters": "crm.utils.jinja_filters"
# }

# Setup wizard
# setup_wizard_requires = "assets/crm/js/setup_wizard.js"
# setup_wizard_stages = "crm.setup.setup_wizard.setup_wizard.get_setup_stages"
setup_wizard_complete = ["crm.demo.api.create_demo_data", "crm.install.align_currency_with_company"]
# setup_wizard_test = "crm.setup.setup_wizard.test_setup_wizard.run_setup_wizard_test"

# Installation
# ------------

before_install = "crm.permissions.framework.before_install"
after_install = "crm.install.after_install"

# Uninstallation
# ------------

before_uninstall = "crm.uninstall.before_uninstall"
# after_uninstall = "crm.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "crm.utils.before_app_install"
after_app_install = "crm.api.whatsapp.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "crm.utils.before_app_uninstall"
# after_app_uninstall = "crm.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "crm.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

permission_query_conditions = {
	"WhatsApp Message": "crm.permissions.whatsapp_read.message_query_conditions",
	"CRM Offer": "crm.offers.permissions.get_permission_query_conditions",
	"CRM Pipeline": "crm.pipeline.services.configuration.pipeline_query",
	"CRM Webchat Session": "crm.fcrm.doctype.crm_webchat_session.crm_webchat_session.get_permission_query_conditions",
	"CRM Webchat Message": "crm.fcrm.doctype.crm_webchat_message.crm_webchat_message.get_permission_query_conditions",
	"CRM Channel Message": "crm.fcrm.doctype.crm_channel_message.crm_channel_message.get_permission_query_conditions",
	"CRM Outbound Intent": "crm.fcrm.doctype.crm_outbound_intent.crm_outbound_intent.get_permission_query_conditions",
	"CRM Conversation": "crm.fcrm.doctype.crm_conversation.crm_conversation.get_permission_query_conditions",
	"CRM Conversation Control Event": "crm.fcrm.doctype.crm_conversation_control_event.crm_conversation_control_event.get_permission_query_conditions",
	"CRM Inquiry": "crm.fcrm.doctype.crm_inquiry.crm_inquiry.get_permission_query_conditions",
	"CRM Inquiry Person": "crm.fcrm.doctype.crm_inquiry_person.crm_inquiry_person.get_permission_query_conditions",
	"CRM Lead": "crm.permissions.org_hierarchy.get_lead_permission_query_conditions",
	"CRM Deal": "crm.permissions.org_hierarchy.get_deal_permission_query_conditions",
	"CRM Call Log": "crm.permissions.org_hierarchy.get_call_log_permission_query_conditions",
	"CRM Notification": "crm.fcrm.doctype.crm_notification.crm_notification.get_permission_query_conditions",
	# Salas: a person lists only the rooms they are in (crm.salas.access)
	"Sala": "crm.salas.access.room_query",
	"Sala Miembro": "crm.salas.access.member_query",
	"Sala Mensaje": "crm.salas.access.message_query",
	# personal mailboxes: only their owner reads them (ANDed with Frappe's own condition)
	"Communication": "crm.permissions.correo.communication_query",
	"Email Account": "crm.permissions.correo.email_account_query",
}

has_permission = {
	"Communication": "crm.permissions.correo.communication_permission",
	"Email Account": "crm.permissions.correo.email_account_permission",
	"WhatsApp Message": "crm.permissions.whatsapp_read.message_permission",
	"CRM Offer": "crm.offers.permissions.has_permission",
	"CRM Pipeline": "crm.pipeline.services.configuration.pipeline_permission",
	"CRM Webchat Session": "crm.fcrm.doctype.crm_webchat_session.crm_webchat_session.has_permission",
	"CRM Webchat Message": "crm.fcrm.doctype.crm_webchat_message.crm_webchat_message.has_permission",
	"CRM Channel Message": "crm.fcrm.doctype.crm_channel_message.crm_channel_message.has_permission",
	"CRM Outbound Intent": "crm.fcrm.doctype.crm_outbound_intent.crm_outbound_intent.has_permission",
	"CRM Conversation": "crm.fcrm.doctype.crm_conversation.crm_conversation.has_permission",
	"CRM Conversation Control Event": "crm.fcrm.doctype.crm_conversation_control_event.crm_conversation_control_event.has_permission",
	"CRM Inquiry": "crm.fcrm.doctype.crm_inquiry.crm_inquiry.has_permission",
	"CRM Inquiry Person": "crm.fcrm.doctype.crm_inquiry_person.crm_inquiry_person.has_permission",
	"CRM Lead": "crm.permissions.org_hierarchy.has_lead_permission",
	"CRM Deal": "crm.permissions.org_hierarchy.has_deal_permission",
	"CRM Call Log": "crm.permissions.org_hierarchy.has_call_log_permission",
	"CRM Notification": "crm.fcrm.doctype.crm_notification.crm_notification.has_permission",
	# Salas: an active member who can read the room's record (crm.salas.access)
	"Sala": "crm.salas.access.room_permission",
	"Sala Miembro": "crm.salas.access.child_permission",
	"Sala Mensaje": "crm.salas.access.child_permission",
}

filter_shared_documents = {
	"WhatsApp Message": "crm.permissions.whatsapp_read.filter_shared_messages",
	"CRM Notification": "crm.fcrm.doctype.crm_notification.crm_notification.filter_shared_documents",
	"CRM Offer": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Offer Link": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Offer Message": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Lead": "crm.pipeline.services.configuration.filter_shared_documents",
	"CRM Deal": "crm.pipeline.services.configuration.filter_shared_documents",
	"CRM Pipeline": "crm.pipeline.services.configuration.filter_shared_documents",
	"CRM Webchat Session": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Webchat Message": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Channel Message": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Outbound Intent": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Conversation": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Conversation Control Event": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Inquiry": "crm.pipeline.services.configuration.deny_shared_documents",
	"CRM Inquiry Person": "crm.pipeline.services.configuration.deny_shared_documents",
}

# DocType Class
# ---------------
# Override standard doctype classes

override_doctype_class = {
	"Contact": "crm.overrides.contact.CustomContact",
	"Email Template": "crm.overrides.email_template.CustomEmailTemplate",
}

# Document Events
# ---------------
# Hook on document methods and events

# WhatsApp template variables (frappe_whatsapp.template_vars): the customer's
# names on a Deal / Lead, shared by the composer, the API send and wa.me links.
whatsapp_template_context = {
	"CRM Deal": ["crm.api.whatsapp_template_context.CRM_DEAL"],
	"CRM Lead": ["crm.api.whatsapp_template_context.CRM_LEAD"],
}

# Who carries the shop's calls (crm.telephony.provider.Provider): an app adds its own provider here.
crm_telephony_providers = [
	"crm.integrations.twilio.provider.TwilioProvider",
	"crm.integrations.exotel.provider.ExotelProvider",
	"crm.integrations.whatsapp_calls.provider.WhatsAppProvider",
]
# frappe_whatsapp hands over what Meta reports about a call and a customer's «you may call me».
whatsapp_call_event = ["crm.integrations.whatsapp_calls.events.on_event"]
whatsapp_call_permission = ["crm.integrations.whatsapp_calls.events.on_permission"]
# A customer known only by their WhatsApp user id gave their number.
whatsapp_number_known = ["crm.whatsapp_peer.on_number_known"]

# CRM's own API inbox channel (a CRM Integration bridging another channel through n8n).
crm_channel_adapters = {"API": "crm.integrations.channel"}

doc_events = {
	# document.* webhook events (crm.integrations.documents): a cached set check first.
	"*": {
		"after_insert": "crm.integrations.documents.after_insert",
		# Salas: a record's new people join its open room (a cached settings check first).
		"on_update": ["crm.integrations.documents.on_update", "crm.salas.jobs.record_updated"],
		"on_update_after_submit": ["crm.integrations.documents.on_update", "crm.salas.jobs.record_updated"],
		"on_submit": "crm.integrations.documents.on_submit",
		"on_cancel": "crm.integrations.documents.on_cancel",
		# The shell's live views ask when a doctype last changed (crm.live_sync): every save,
		# db_set and delete notes it, one write per transaction after the commit.
		"on_change": "crm.live_sync.journal.note_change",
		"on_trash": ["crm.integrations.documents.on_trash", "crm.live_sync.journal.note_change"],
	},
	# The shipped translations hold DocType names, labels and Select options (crm.shell_dictionary).
	"DocType": {"on_update": "crm.shell_dictionary.clear", "on_trash": "crm.shell_dictionary.clear"},
	"Custom Field": {"on_update": "crm.shell_dictionary.clear", "on_trash": "crm.shell_dictionary.clear"},
	"Property Setter": {"on_update": "crm.shell_dictionary.clear", "on_trash": "crm.shell_dictionary.clear"},
	"CRM Holiday List": {"on_update": "crm.integrations.whatsapp_calls.hours.sync_soon"},
	"CRM Deal Status": {"after_insert": "crm.pipeline.services.configuration.add_legacy_status"},
	"Contact": {
		"validate": ["crm.api.contact.validate"],
		"after_insert": ["crm.integrations.events.on_record_insert"],
		"on_update": [
			"crm.integrations.events.on_record_update",
			"crm.pipeline.hooks.follow_contact_rename",
		],
	},
	"Notification Log": {
		"before_insert": ["crm.extends.notification_log.before_insert"],
		"after_insert": ["crm.api.hoy.invalidate_on_doc_event"],
		"on_update": ["crm.api.hoy.invalidate_on_doc_event"],
	},
	"Custom DocPerm": {
		"on_update": ["crm.api.shell.invalidate_custom_docperm"],
		"on_trash": ["crm.api.shell.invalidate_custom_docperm"],
	},
	"CRM Dashboard": {
		"on_update": ["crm.api.dashboard.bump_dashboard_cache"],
	},
	"Event": {
		"after_insert": ["crm.api.hoy.invalidate_on_doc_event"],
		"on_update": ["crm.api.hoy.invalidate_on_doc_event"],
		"on_trash": ["crm.api.hoy.invalidate_on_doc_event"],
	},
	"CRM Shift Note": {
		"after_insert": ["crm.api.hoy.invalidate_on_doc_event"],
		"on_update": ["crm.api.hoy.invalidate_on_doc_event"],
	},
	"Email Account": {
		"validate": ["crm.permissions.correo.email_account_validate"],
		"on_update": ["crm.permissions.correo.email_account_changed"],
		"on_trash": ["crm.permissions.correo.email_account_changed"],
	},
	"ToDo": {
		"before_insert": ["crm.owner_assignment.mark"],
		"after_insert": [
			"crm.api.todo.after_insert",
			"crm.lead.follow_up.on_todo_insert",
			"crm.api.hoy.invalidate_on_doc_event",
		],
		# Salas: whoever a record with rooms is assigned to joins its open room.
		"on_update": [
			"crm.api.todo.on_update",
			"crm.salas.jobs.assignment_changed",
			"crm.api.hoy.invalidate_on_doc_event",
		],
		"on_trash": ["crm.api.hoy.invalidate_on_doc_event"],
	},
	"Communication": {
		"validate": ["crm.permissions.correo.communication_validate"],
		"after_insert": ["crm.utils.on_communication_insert"],
		"on_update": ["crm.utils.on_communication_update"],
	},
	"Comment": {
		"after_insert": ["crm.utils.on_comment_insert"],
		"on_update": ["crm.api.comment.on_update"],
	},
	"WhatsApp Message": {
		"validate": ["crm.api.whatsapp.validate"],
		"after_insert": [
			"crm.integrations.events.on_message_insert",
			"crm.inbox.customer_message.on_message_insert",
			"crm.api.hoy.invalidate_on_doc_event",
		],
		"on_update": ["crm.api.whatsapp.on_update", "crm.integrations.events.on_message_update"],
	},
	"CRM Deal": {
		"validate": ["crm.pipeline.hooks.ensure_deal_name"],
		"after_insert": [
			"crm.integrations.events.on_record_insert",
			"crm.api.hoy.invalidate_on_doc_event",
		],
		"on_update": [
			"crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.create_customer_in_erpnext",
			"crm.integrations.events.on_record_update",
			"crm.api.hoy.invalidate_on_doc_event",
		],
	},
	"CRM Task": {
		"after_insert": ["crm.pipeline.hooks.on_task_change", "crm.api.hoy.invalidate_on_doc_event"],
		"on_update": [
			"crm.pipeline.hooks.on_task_change",
			# A person's edit/closure of an automated follow-up goes to the app
			# that owns its source (contract: CRM_FOLLOWUP_TASK_API §6).
			"crm.pipeline.services.follow_up.route_person_change",
			"crm.api.hoy.invalidate_on_doc_event",
		],
		"on_trash": ["crm.pipeline.hooks.on_task_change", "crm.api.hoy.invalidate_on_doc_event"],
	},
	"Sales Order": {
		"before_validate": [
			"crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.create_customer_on_sales_order"
		],
	},
	# Resultados: a submitted or cancelled sale or cash closing retires cached cards after commit.
	"Sales Invoice": {
		"on_submit": ["crm.resultados_cards.bump_generation"],
		"on_cancel": ["crm.resultados_cards.bump_generation"],
	},
	"POS Invoice": {
		"on_submit": ["crm.resultados_cards.bump_generation"],
		"on_cancel": ["crm.resultados_cards.bump_generation"],
	},
	"POS Closing Shift": {
		"on_submit": ["crm.resultados_cards.bump_generation"],
		"on_cancel": ["crm.resultados_cards.bump_generation"],
	},
	"Item": {
		"after_insert": ["crm.integrations.erpnext.item.after_insert"],
		"on_update": ["crm.integrations.erpnext.item.on_update"],
		"before_rename": ["crm.integrations.erpnext.item.before_rename"],
		"after_rename": ["crm.integrations.erpnext.item.after_rename"],
		"on_trash": ["crm.integrations.erpnext.item.on_trash"],
	},
	"User Permission": {
		"before_validate": ["crm.integrations.erpnext.user_permission.before_validate"],
		"after_insert": ["crm.integrations.erpnext.user_permission.after_insert"],
		"on_update": ["crm.integrations.erpnext.user_permission.on_update"],
		"on_trash": ["crm.integrations.erpnext.user_permission.on_trash"],
	},
	"DocShare": {
		"before_validate": ["crm.integrations.erpnext.doc_share.before_validate"],
		"after_insert": ["crm.integrations.erpnext.doc_share.after_insert"],
		"on_update": ["crm.integrations.erpnext.doc_share.on_update"],
		"on_trash": ["crm.integrations.erpnext.doc_share.on_trash"],
	},
	"User": {
		"before_validate": ["crm.api.live_demo.validate_user"],
		"validate_reset_password": ["crm.api.live_demo.validate_reset_password"],
	},
	# Integration webhooks: producers only queue a delivery; payloads are built later as the
	# connection's user (crm.integrations.events). A disconnected n8n never blocks these saves.
	"CRM Lead": {
		# The first follow-up the shop asks for (the Prospectos settings, crm.lead.follow_up).
		"after_insert": ["crm.integrations.events.on_record_insert", "crm.lead.follow_up.on_lead_insert"],
		"on_update": ["crm.integrations.events.on_record_update"],
	},
	"CRM Inquiry": {"after_insert": ["crm.integrations.events.on_inquiry_insert"]},
	"CRM Conversation": {"after_insert": ["crm.integrations.events.on_conversation_insert"]},
	"CRM Conversation Control Event": {
		"after_insert": ["crm.integrations.events.on_control_event", "crm.inbox.csat.on_control_event"]
	},
	"CRM Outbound Intent": {"on_update": ["crm.integrations.events.on_intent_update"]},
	# Customer inbox follow-up (snooze wake, away message, assignment) runs after commit.
	"CRM Webchat Message": {
		"after_insert": [
			"crm.integrations.events.on_message_insert",
			"crm.inbox.customer_message.on_message_insert",
		]
	},
	"Messenger Message": {
		"after_insert": [
			"crm.integrations.events.on_message_insert",
			"crm.inbox.customer_message.on_message_insert",
			"crm.api.hoy.invalidate_on_doc_event",
		]
	},
	"CRM Channel Message": {
		"after_insert": [
			"crm.integrations.events.on_message_insert",
			"crm.inbox.customer_message.on_message_insert",
		]
	},
}

# Scheduled Tasks
# ---------------

scheduler_events = {
	"all": ["crm.api.event.trigger_offset_event_notifications"],
	"hourly": ["crm.api.event.trigger_hourly_event_notifications"],
	"daily": [
		"crm.api.event.trigger_daily_event_notifications",
		"crm.fcrm.doctype.crm_invitation.crm_invitation.expire_invitations",
		"crm.fcrm.doctype.crm_view_settings.crm_view_settings.clear_old_versions",
		"crm.forms.wiring.send_daily_digests",
		"crm.integrations.webhooks.purge",
		"crm.inbox.csat.expire_due",
		"crm.salas.jobs.archive_closed_rooms",
		"crm.api.webchat.purge_old_files",
		"crm.integrations.whatsapp_calls.hours.sync",
	],
	"weekly": ["crm.api.event.trigger_weekly_event_notifications"],
	"daily_long": ["crm.lead_syncing.background_sync.sync_leads_from_sources_daily"],
	"hourly_long": ["crm.lead_syncing.background_sync.sync_leads_from_sources_hourly"],
	"monthly_long": ["crm.lead_syncing.background_sync.sync_leads_from_sources_monthly"],
	"cron": {
		# One job per beat for the cheap sweeps (crm.scheduling): outbox and webhook
		# retries every minute; snoozes and reply-goal alerts every five.
		"* * * * *": ["crm.scheduling.every_minute"],
		"*/5 * * * *": [
			"crm.lead_syncing.background_sync.sync_leads_from_sources_5_minutes",
			"crm.scheduling.every_five_minutes",
		],
		"*/10 * * * *": ["crm.lead_syncing.background_sync.sync_leads_from_sources_10_minutes"],
		"*/15 * * * *": [
			"crm.lead_syncing.background_sync.sync_leads_from_sources_15_minutes",
			"crm.pipeline.services.reminders.remind_due",
		],
		"0 9 * * *": ["crm.pipeline.services.reminders.escalate_overdue"],
		# «Resumen de ayer»: each hour checks whether it is the owner's hour (crm.morning).
		"2 * * * *": ["crm.morning.send_due"],
	},
}

# Testing
# -------

before_tests = "crm.tests.before_tests"

# Overriding Methods
# ------------------------------
#
# Every Link field and picker reads the words in the order typed («pan sm a05»).
override_whitelisted_methods = {
	"frappe.desk.search.search_link": "crm.utils.buscar.search_link",
}
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# "Task": "crm.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# Delivery logs keep pointing at the record they describe, a deleted one included.
ignore_links_on_delete = ["Failed Lead Sync Log", "CRM Integration Delivery"]

# Request Events
# ----------------
before_request = [
	"crm.permissions.framework.check_request",
	"crm.api.webchat.prepare_request",
]

before_migrate = ["crm.permissions.framework.before_migrate"]
# after_request = ["crm.utils.after_request"]

# Job Events
# ----------
before_job = ["crm.permissions.framework.check_job"]
# after_job = ["crm.utils.after_job"]

filter_version_history = {
	"CRM Lead": "crm.permissions.activity_history.project",
	"CRM Deal": "crm.permissions.activity_history.project",
}

filter_link_titles = {
	"CRM Lead": "crm.permissions.link_titles.project",
	"CRM Deal": "crm.permissions.link_titles.project",
}

# User Data Protection
# --------------------

# user_data_fields = [
# {
# "doctype": "{doctype_1}",
# "filter_by": "{filter_by}",
# "redact_fields": ["{field_1}", "{field_2}"],
# "partial": 1,
# },
# {
# "doctype": "{doctype_2}",
# "filter_by": "{filter_by}",
# "partial": 1,
# },
# {
# "doctype": "{doctype_3}",
# "strict": False,
# },
# {
# "doctype": "{doctype_4}"
# }
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# "crm.auth.validate"
# ]

# Resultados (Shell S5.3): all 22 sales cards, scope, documents lens, plus deals & Encuestas.
muelle_resultados_cards = [
	"crm.resultados_cards.ventas",
	"crm.resultados_cards.tickets",
	"crm.resultados_cards.ticket_promedio",
	"crm.resultados_cards.promedio_diario",
	"crm.resultados_cards.tratos",
	"crm.resultados_cards.tendencia",
	"crm.resultados_cards.tiendas",
	"crm.resultados_cards.meta",
	"crm.resultados_cards.margen",
	"crm.resultados_cards.descuentos",
	"crm.resultados_cards.devoluciones",
	"crm.resultados_cards.cancelaciones",
	"crm.resultados_cards.efectivo",
	"crm.resultados_cards.clientes",
	"crm.resultados_cards.por_cobrar",
	"crm.resultados_cards.credito",
	"crm.resultados_cards.encuestas",
	"crm.resultados_cards.mix_grupos",
	"crm.resultados_cards.top_articulos",
	"crm.resultados_cards.vendedores",
	"crm.resultados_cards.formas_pago",
	"crm.resultados_cards.por_hora",
	"crm.resultados_cards.dia_semana",
	"crm.resultados_cards.hora_dia",
]
muelle_resultados_scope = ["crm.resultados_cards.scope"]
muelle_resultados_documents = ["crm.resultados_cards.documents"]
muelle_resultados_document = ["crm.resultados_cards.document"]

# Tableros (doco docs/TABLEROS.md): every Resultados card is a board source.
doco_tablero_sources = ["crm.tableros.catalogo"]

# Aprobaciones (Shell D12): open Frappe Workflow Actions in Pendientes «Por aprobar»
# (contract: doco.pendientes.aprobaciones). Warranty Claim stays with doco Garantías.
doco_approval_sources = ["crm.api.automatizaciones.flujo_aprobaciones"]

# Metas (doco.metas, Equipo's Metas): the inbox's reply and closing goals and the
# deals and leads a person won or answered in time (contract: doco.metas.indicadores).
doco_metas_indicadores = ["crm.metas.indicators"]

after_migrate = [
	"crm.utils.idle_gate.clear_on_event",
	"crm.fcrm.doctype.fcrm_settings.fcrm_settings.after_migrate",
	"crm.pipeline.services.configuration.sync_legacy_statuses",
	"crm.api.whatsapp.add_roles",
	"crm.install.add_default_scripts",
	"crm.install.add_web_form_custom_fields",
	"crm.install.add_invoice_deal_indexes",
	"crm.api.deal_queues.ensure_default_queues",
	"crm.shell_dictionary.rebuild",
]

# Virtual list columns: {doctype: [provider modules]}; any app may add its own.
# See crm.api.list_columns for the provider contract.
crm_virtual_list_columns = {"CRM Deal": ["crm.api.list_columns_crm"]}

standard_dropdown_items = [
	{
		"name1": "app_selector",
		"label": "Apps",
		"type": "Route",
		"route": "#",
		"is_standard": 1,
	},
	{
		"name1": "settings",
		"label": "Settings",
		"type": "Route",
		"icon": "settings",
		"route": "#",
		"is_standard": 1,
	},
	{
		"name1": "login_to_fc",
		"label": "Login to Frappe Cloud",
		"type": "Route",
		"route": "#",
		"is_standard": 1,
	},
	{
		"name1": "about",
		"label": "About",
		"type": "Route",
		"icon": "info",
		"route": "#",
		"is_standard": 1,
	},
	{
		"name1": "separator",
		"label": "",
		"type": "Separator",
		"is_standard": 1,
	},
	{
		"name1": "logout",
		"label": "Log out",
		"type": "Route",
		"icon": "log-out",
		"route": "#",
		"is_standard": 1,
	},
]

# «Ajustes del negocio» (crm.business_settings): crm's own rows; other apps add theirs.
muelle_business_settings = ["crm.business_settings.crm_rows"]

# Salas: room messages on a record's Desk timeline, for the room's members only (a cached
# settings check first, so a doctype without rooms costs nothing).
additional_timeline_content = {"*": ["crm.salas.messages.desk_timeline"]}

# Unified domain event bus (hook-only emission; zero cross-app imports).
for _de_doctype, _de_event, _de_handler in (
	("CRM Deal", "on_update", "crm.domain_events.on_deal_update"),
	("CRM Lead", "after_insert", "crm.domain_events.on_lead_insert"),
):
	_de_cur = doc_events.setdefault(_de_doctype, {}).get(_de_event) or []
	doc_events[_de_doctype][_de_event] = [
		*([_de_cur] if isinstance(_de_cur, str) else _de_cur),
		_de_handler,
	]
