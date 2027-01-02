import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class QuoteItem(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    description: str = Field(min_length=1, max_length=200)
    quantity: Decimal = Field(gt=0, le=1_000_000, decimal_places=2)
    unit_price: Decimal = Field(ge=0, le=1_000_000_000, decimal_places=2)


class QuoteWrite(BaseModel):
    """Everything a person fills in. Totals are never accepted from the client: the server works them out."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=120)
    items: list[QuoteItem] = Field(min_length=1, max_length=50)
    tax_percent: Decimal = Field(default=Decimal("0"), ge=0, le=100, decimal_places=2)
    valid_until: date | None = None
    seller_details: str = Field(default="", max_length=600)
    notes: str = Field(default="", max_length=1000)

    @field_validator("title")
    @classmethod
    def one_line(cls, v: str) -> str:
        return " ".join(v.split())


class QuoteCreate(QuoteWrite):
    lead_id: uuid.UUID


class AcceptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    record_sale: bool = True


class InvoiceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    due_date: date | None = None


class QuoteItemOut(BaseModel):
    description: str
    quantity: float
    unit_price: float
    amount: float


class QuoteOut(BaseModel):
    id: uuid.UUID
    number: str
    invoice_number: str | None
    status: str
    title: str
    lead_id: uuid.UUID | None
    customer_name: str
    customer_company: str | None
    customer_email: str | None
    seller_details: str
    notes: str
    items: list[QuoteItemOut]
    tax_percent: float
    subtotal: float
    tax: float
    total: float
    valid_until: date | None
    due_date: date | None
    overdue: bool
    sale_recorded: bool
    accepted_at: datetime | None
    invoiced_at: datetime | None
    paid_at: datetime | None
    created_at: datetime


class QuoteList(BaseModel):
    items: list[QuoteOut]
    unpaid_total: float


class QuoteDefaults(BaseModel):
    seller_details: str
    tax_percent: float
