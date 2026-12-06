"""Salas settings: rooms on or off, which records open one, who joins, when they archive."""

from frappe.model.document import Document


class SalasSettings(Document):
	def validate(self):
		from crm.salas import settings

		settings.validate(self)

	def on_update(self):
		from crm.salas import settings

		settings.clear_cache()
