"""Pure batch-size validation and receipt aggregation for shop sales stage backfill."""

DEFAULT_API_BATCH = 200
MAX_API_BATCH = 500


def clamp_batch_size(batch_size) -> int:
	"""Validate a requested API batch size (1..MAX_API_BATCH, default DEFAULT_API_BATCH)."""
	if batch_size is None or batch_size == "":
		return DEFAULT_API_BATCH
	if isinstance(batch_size, bool):
		raise ValueError("batch_size must be an integer")
	try:
		value = int(batch_size)
	except (TypeError, ValueError) as exc:
		raise ValueError("batch_size must be an integer") from exc
	if value < 1 or value > MAX_API_BATCH:
		raise ValueError(f"batch_size must be between 1 and {MAX_API_BATCH}")
	return value


def summarize_batch(planned, batch_moves, *, stages, at, by, pipeline) -> dict:
	"""Build a batch receipt from planned moves and the slice actually applied."""
	movable = sum(1 for m in planned if not m.blocked)
	blocked = [{"name": m.name, "from": m.from_status} for m in planned if m.blocked]
	moved = len(batch_moves)
	remaining = max(0, movable - moved)
	return {
		"moved": moved,
		"skipped_blocked": len(blocked),
		"remaining": remaining,
		"done": remaining == 0,
		"pipeline": pipeline,
		"to_stage": {stage: sum(1 for m in batch_moves if m.to_status == stage) for stage in stages},
		"at": str(at),
		"by": by,
		"blocked": blocked[:50],
	}
