from typing import Any

PLAN_TIERS = ("internal", "poc", "starter", "pro", "enterprise")

PLAN_ENTITLEMENTS: dict[str, dict[str, bool | int]] = {
    "internal": {
        "knowledge": True,
        "skills": True,
        "models": True,
        "agents": True,
        "conversations": True,
        "channels_web": True,
        "channels_whatsapp": True,
        "max_agents": 100,
        "max_knowledge_sources": 5000,
        "max_skills": 200,
        "max_monthly_messages": 500000,
    },
    "poc": {
        "knowledge": True,
        "skills": True,
        "models": False,
        "agents": True,
        "conversations": True,
        "channels_web": True,
        "channels_whatsapp": False,
        "max_agents": 2,
        "max_knowledge_sources": 50,
        "max_skills": 10,
        "max_monthly_messages": 5000,
    },
    "starter": {
        "knowledge": True,
        "skills": True,
        "models": False,
        "agents": True,
        "conversations": True,
        "channels_web": True,
        "channels_whatsapp": False,
        "max_agents": 3,
        "max_knowledge_sources": 100,
        "max_skills": 15,
        "max_monthly_messages": 15000,
    },
    "pro": {
        "knowledge": True,
        "skills": True,
        "models": True,
        "agents": True,
        "conversations": True,
        "channels_web": True,
        "channels_whatsapp": True,
        "max_agents": 10,
        "max_knowledge_sources": 500,
        "max_skills": 50,
        "max_monthly_messages": 100000,
    },
    "enterprise": {
        "knowledge": True,
        "skills": True,
        "models": True,
        "agents": True,
        "conversations": True,
        "channels_web": True,
        "channels_whatsapp": True,
        "max_agents": 50,
        "max_knowledge_sources": 2500,
        "max_skills": 150,
        "max_monthly_messages": 500000,
    },
}


def resolve_entitlements(
    plan_tier: str,
    overrides: dict[str, Any] | None = None,
) -> dict[str, bool | int]:
    base = dict(PLAN_ENTITLEMENTS.get(plan_tier, PLAN_ENTITLEMENTS["starter"]))
    if overrides:
        for key, value in overrides.items():
            if isinstance(value, (bool, int)):
                base[key] = value
    return base
