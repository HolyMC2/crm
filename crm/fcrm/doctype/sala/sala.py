"""A room tied to a record (or to a team): who talks about it and what they said."""

from frappe.model.document import Document


class Sala(Document):
	def validate(self):
		self.title = (self.title or "").strip()[:140]
		if not self.linked_doctype:
			self.linked_name = None
