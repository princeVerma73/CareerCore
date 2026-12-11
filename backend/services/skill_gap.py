from backend.services.skill_normalizer import build_skill_lookup, normalize_skill_key


def normalize_skill(skill: str) -> str:
    """Return lowercase canonical comparison key for a skill string."""
    return normalize_skill_key(skill)


def calculate_skill_gap(
    candidate_skills,
    required_skills,
    preferred_skills=None,
):
    preferred_skills = preferred_skills or []

    candidate_lookup = build_skill_lookup(candidate_skills)
    required_lookup = build_skill_lookup(required_skills)
    preferred_lookup = build_skill_lookup(preferred_skills)

    candidate_keys = set(candidate_lookup)
    required_keys = set(required_lookup)
    preferred_keys = set(preferred_lookup)

    matched_required_keys = candidate_keys.intersection(required_keys)
    missing_required_keys = required_keys - candidate_keys

    matched_preferred_keys = candidate_keys.intersection(preferred_keys)
    missing_preferred_keys = preferred_keys - candidate_keys

    if required_keys:
        required_coverage = round(
            (len(matched_required_keys) / len(required_keys)) * 100, 2
        )
    else:
        required_coverage = None

    if preferred_keys:
        preferred_coverage = round(
            (len(matched_preferred_keys) / len(preferred_keys)) * 100, 2
        )
    else:
        preferred_coverage = None

    return {
        "matched_required": sorted(required_lookup[k] for k in matched_required_keys),
        "missing_required": sorted(required_lookup[k] for k in missing_required_keys),
        "matched_preferred": sorted(preferred_lookup[k] for k in matched_preferred_keys),
        "missing_preferred": sorted(preferred_lookup[k] for k in missing_preferred_keys),
        "required_skill_coverage": required_coverage,
        "preferred_skill_coverage": preferred_coverage,
    }