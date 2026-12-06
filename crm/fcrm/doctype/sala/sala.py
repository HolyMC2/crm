"""A room tied to a record (or to a team): who talks about it and what they said.

Rules live in crm.salas; the controller only keeps the stored shape valid."""

from frappe.model.document import Document


class Sala(Document):
	def validate(self):
		self.title = (self.title or "").strip()[:140]
		if not self.linked_doctype:
			self.linked_name = None
