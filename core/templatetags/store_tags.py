from django import template
from decimal import Decimal

register = template.Library()


@register.filter(name="pkr")
def pkr_format(value):
    """
    Format a decimal/float/int as Rs. X,XXX
    Example: 4500 -> Rs. 4,500
    """
    if value is None or value == "":
        return "Rs. 0"
    try:
        val = Decimal(str(value))
        # Format with commas and no unnecessary trailing .00 if whole
        if val == int(val):
            return f"Rs. {int(val):,}"
        return f"Rs. {val:,.2f}"
    except (ValueError, TypeError):
        return f"Rs. {value}"


@register.simple_tag(takes_context=True)
def query_transform(context, **kwargs):
    """
    Returns updated query string preserving other existing GET parameters.
    Usage: {% query_transform page=2 %} or {% query_transform sort='price_asc' %}
    """
    request = context.get("request")
    if not request:
        return ""
    updated = request.GET.copy()
    for k, v in kwargs.items():
        if v is not None:
            updated[k] = v
        else:
            updated.pop(k, None)
    return updated.urlencode()
