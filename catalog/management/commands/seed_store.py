import os
from decimal import Decimal
from django.core.management.base import BaseCommand
from django.contrib.auth.models import User
from django.conf import settings
from PIL import Image, ImageDraw
from catalog.models import Category, Product, ProductImage
from core.models import StoreSettings
from orders.models import Order, OrderItem, OrderStatusHistory


def generate_product_image(filepath, title, prod_type, shape, frame_color, mat_color, bg_color):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    size = (800, 800)
    img = Image.new("RGB", size, color=bg_color)
    draw = ImageDraw.Draw(img)

    # Draw refined interior shadow
    draw.rectangle([(130, 130), (670, 670)], fill="#E3DFD7")

    if prod_type == "MIRROR":
        if shape == "round":
            # Outer frame
            draw.ellipse([(150, 150), (650, 650)], outline=frame_color, width=24)
            # Inner reflection gradient effect
            draw.ellipse([(174, 174), (626, 626)], fill="#EAEFF5")
            draw.polygon([(260, 180), (320, 180), (480, 620), (420, 620)], fill="#F8FAFC")
            draw.ellipse([(200, 200), (600, 600)], outline="#D0D7DE", width=2)
        elif shape == "arch":
            # Arched shape
            draw.rounded_rectangle([(180, 150), (620, 650)], radius=180, outline=frame_color, width=22)
            draw.rounded_rectangle([(202, 172), (598, 628)], radius=160, fill="#EBF1F6")
            draw.polygon([(280, 180), (330, 180), (510, 620), (460, 620)], fill="#F8FAFC")
        else:  # rectangle or other
            draw.rectangle([(180, 140), (620, 660)], outline=frame_color, width=22)
            draw.rectangle([(202, 162), (598, 638)], fill="#ECF2F7")
            draw.polygon([(270, 170), (340, 170), (530, 630), (460, 630)], fill="#FFFFFF")
    else:  # FRAME
        if shape == "square":
            draw.rectangle([(160, 160), (640, 640)], outline=frame_color, width=26)
            draw.rectangle([(186, 186), (614, 614)], outline="#D6B888", width=3)
            # Matboard
            draw.rectangle([(189, 189), (611, 611)], fill=mat_color)
            # Artwork interior
            draw.rectangle([(280, 280), (520, 520)], fill="#23211F")
            draw.rectangle([(290, 290), (510, 510)], outline="#E8E2D6", width=2)
        else:
            # Classic rectangular frame
            draw.rectangle([(170, 130), (630, 670)], outline=frame_color, width=28)
            draw.rectangle([(198, 158), (602, 642)], outline="#D6B888", width=4)
            # Matboard
            draw.rectangle([(202, 162), (598, 638)], fill=mat_color)
            # Artwork interior
            draw.rectangle([(270, 230), (530, 570)], fill="#252422")
            draw.rectangle([(280, 240), (520, 560)], outline="#E8E2D6", width=2)

    # Refined brand watermark stamp
    draw.text((280, 720), "NISAR'S FRAME COLLECTION", fill="#7D7468")

    img.save(filepath, format="JPEG", quality=88)


class Command(BaseCommand):
    help = "Seed database with Tahir's Frame home decor catalog and sample store data."

    def handle(self, *args, **options):
        self.stdout.write("Seeding Tahir's Frame Home Decor catalog...")

        # The sample order uses a non-login sample customer. Admins must be
        # created explicitly with createsuperuser and never receive a default password.
        customer_user, customer_created = User.objects.get_or_create(
            username="customer@example.com",
            defaults={
                "email": "customer@example.com",
                "first_name": "Hamza",
                "last_name": "Khan",
            },
        )
        if customer_created:
            customer_user.set_unusable_password()
            customer_user.save(update_fields=["password"])
        cust_profile = customer_user.profile
        cust_profile.phone_number = "+92 321 9876543"
        cust_profile.default_address = "House 42-B, Sector F-8/2"
        cust_profile.city = "Islamabad"
        cust_profile.save()

        # 3. Store Settings
        settings_obj = StoreSettings.get_settings()
        settings_obj.store_name = "Nisar's Frame Collection"
        settings_obj.tagline = "Frame Your Moments. Reflect Your Style."
        settings_obj.phone = "+92 301 2581283"
        settings_obj.whatsapp = "+92 301 2581283"
        settings_obj.email = "info@nisarsframe.pk"
        settings_obj.address = "H. Nizammudin Building, Shop #2, Near Mazaidar Haleem, Karachi, Pakistan"
        settings_obj.delivery_fee = Decimal("250.00")
        settings_obj.free_delivery_threshold = Decimal("5000.00")
        settings_obj.announcement_text = "Premium Frames & Mirrors — Delivered Safely Across Pakistan"
        settings_obj.is_announcement_active = True
        settings_obj.hero_heading = "Frame Your Moments. Reflect Your Style."
        settings_obj.hero_subheading = "Beautifully crafted frames and mirrors designed to transform your walls and preserve what matters."
        settings_obj.save()

        # 4. Categories Definition
        categories_data = [
            {
                "name": "Wall Frames",
                "slug": "wall-frames",
                "description": "Architectural grade wooden and metal wall frames crafted for statement walls and fine art.",
                "is_featured": True,
                "ordering": 1,
            },
            {
                "name": "Photo & Table Frames",
                "slug": "photo-frames",
                "description": "Desktop, mantel, and tabletop picture frames for family portraits and precious memories.",
                "is_featured": True,
                "ordering": 2,
            },
            {
                "name": "Gallery Frame Sets",
                "slug": "gallery-frame-sets",
                "description": "Curated multi-frame wall sets with custom layout templates for modern living rooms.",
                "is_featured": True,
                "ordering": 3,
            },
            {
                "name": "Decorative & Ornate Frames",
                "slug": "decorative-frames",
                "description": "Antique gold leaf, baroque mouldings, and intricate traditional Pakistani hand-carved frames.",
                "is_featured": True,
                "ordering": 4,
            },
            {
                "name": "Wall & Floor Mirrors",
                "slug": "wall-mirrors",
                "description": "Full-length floor mirrors, architectural arched entryway mirrors, and sleek metal vanity mirrors.",
                "is_featured": True,
                "ordering": 5,
            },
            {
                "name": "Decorative & Arch Mirrors",
                "slug": "decorative-mirrors",
                "description": "Round beveled mirrors, brass sunbursts, and organic asymmetrical statement mirrors.",
                "is_featured": True,
                "ordering": 6,
            },
        ]

        cat_objs = {}
        for cdata in categories_data:
            cat, _ = Category.objects.get_or_create(
                slug=cdata["slug"],
                defaults={
                    "name": cdata["name"],
                    "description": cdata["description"],
                    "is_featured": cdata["is_featured"],
                    "ordering": cdata["ordering"],
                },
            )
            cat_objs[cdata["slug"]] = cat

        # 5. Products Definition (HOME DECOR FRAMES AND MIRRORS ONLY)
        products_data = [
            # FRAMES
            {
                "name": "Royal Walnut Gallery Wall Frame",
                "slug": "royal-walnut-gallery-wall-frame",
                "sku": "TF-F-WLN01",
                "product_type": "FRAME",
                "category": cat_objs["wall-frames"],
                "short_description": "Hand-milled solid walnut wood frame with bevel-cut archival ivory matboard.",
                "full_description": "Our Royal Walnut Gallery Frame is crafted in our Karachi workshop using sustainably sourced solid walnut timber. Featuring museum-quality clear float glass and an acid-free 4-ply conservation matboard, it creates an elegant exhibition-style display for personal photography, certificates, or fine art prints.",
                "regular_price": Decimal("4800.00"),
                "sale_price": Decimal("4200.00"),
                "material": "Solid American Walnut",
                "color": "Rich Dark Walnut",
                "size": "16x20 inches (Frame)",
                "width": "16 inches",
                "height": "20 inches",
                "depth": "1.2 inches",
                "photo_size": "11x14 inches (with mat) / 16x20 without",
                "frame_width": "1.5 inches",
                "shape": "rectangle",
                "orientation": "both",
                "stock_quantity": 24,
                "low_stock_threshold": 4,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#4A2F1B",
                "mat_color": "#FAF8F5",
            },
            {
                "name": "Antique Baroque Gold Leaf Frame",
                "slug": "antique-baroque-gold-leaf-frame",
                "sku": "TF-F-GLD02",
                "product_type": "FRAME",
                "category": cat_objs["decorative-frames"],
                "short_description": "Hand-applied antique gold leaf with intricate rococo relief moulding.",
                "full_description": "A show-stopping decorative frame designed to lend aristocratic grandeur to oil paintings, family portraits, and heritage calligraphy. Each piece is hand-finished with authentic gold leaf distressing and sealed with natural lacquer.",
                "regular_price": Decimal("7500.00"),
                "sale_price": Decimal("6800.00"),
                "material": "Hand-Carved Composite & Hardwood",
                "color": "Antique Gold",
                "size": "20x24 inches",
                "width": "20 inches",
                "height": "24 inches",
                "depth": "2.0 inches",
                "photo_size": "16x20 inches",
                "frame_width": "2.8 inches",
                "shape": "rectangle",
                "orientation": "both",
                "stock_quantity": 12,
                "low_stock_threshold": 3,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#C49A45",
                "mat_color": "#F4EEDC",
            },
            {
                "name": "Minimalist Matte Black Metal Frame",
                "slug": "minimalist-matte-black-metal-frame",
                "sku": "TF-F-BLK03",
                "product_type": "FRAME",
                "category": cat_objs["wall-frames"],
                "short_description": "Ultra-slim extruded aluminum profile in a smooth satin black powder coat.",
                "full_description": "Engineered for minimalist interiors, modern art galleries, and architectural blueprints. Features precision-engineered corner brackets and easy slide-in spring clips for effortless artwork changes.",
                "regular_price": Decimal("3200.00"),
                "sale_price": None,
                "material": "Anodized Aluminum",
                "color": "Matte Satin Black",
                "size": "12x16 inches",
                "width": "12 inches",
                "height": "16 inches",
                "depth": "0.9 inches",
                "photo_size": "8x10 inches (with mat)",
                "frame_width": "0.4 inches",
                "shape": "rectangle",
                "orientation": "both",
                "stock_quantity": 35,
                "low_stock_threshold": 5,
                "is_featured": False,
                "is_best_seller": True,
                "is_new_arrival": True,
                "frame_color": "#1C1C1E",
                "mat_color": "#FFFFFF",
            },
            {
                "name": "Natural White Oak Tabletop Frame",
                "slug": "natural-white-oak-tabletop-frame",
                "sku": "TF-F-OAK04",
                "product_type": "FRAME",
                "category": cat_objs["photo-frames"],
                "short_description": "Tabletop frame with solid brass kickstand and warm natural timber grain.",
                "full_description": "Perfect for desks, nightstands, and consoles. Made with solid untreated white oak protected by a silky organic wax finish. Equipped with a sturdy easel stand and dual wall hanging hardware.",
                "regular_price": Decimal("2400.00"),
                "sale_price": Decimal("1950.00"),
                "material": "Solid White Oak",
                "color": "Natural Blonde Oak",
                "size": "5x7 inches",
                "width": "6.5 inches",
                "height": "8.5 inches",
                "depth": "0.8 inches",
                "photo_size": "5x7 inches",
                "frame_width": "1.0 inch",
                "shape": "rectangle",
                "orientation": "both",
                "stock_quantity": 18,
                "low_stock_threshold": 4,
                "is_featured": True,
                "is_best_seller": False,
                "is_new_arrival": True,
                "frame_color": "#B8976C",
                "mat_color": "#FAF7F2",
            },
            {
                "name": "Curated 7-Piece Gallery Wall Set",
                "slug": "curated-7-piece-gallery-wall-set",
                "sku": "TF-F-SET05",
                "product_type": "FRAME",
                "category": cat_objs["gallery-frame-sets"],
                "short_description": "Complete coordinated 7-frame gallery set with hanging template and hardware.",
                "full_description": "Transform any blank wall into a bespoke art gallery in under 30 minutes. Includes 1 Large (18x24), 2 Medium (11x14), and 4 Accent (8x10) solid ash wood frames with custom cut bevel mats and a full-size paper wall guide.",
                "regular_price": Decimal("18500.00"),
                "sale_price": Decimal("16500.00"),
                "material": "Solid Ash Wood",
                "color": "Warm Sandstone Ash",
                "size": "7 Multi-Size Frames",
                "width": "Combined 60 inches layout",
                "height": "Combined 40 inches layout",
                "depth": "1.1 inches",
                "photo_size": "Assorted (8x10, 11x14, 18x24)",
                "frame_width": "1.2 inches",
                "shape": "rectangle",
                "orientation": "both",
                "stock_quantity": 8,
                "low_stock_threshold": 2,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": True,
                "frame_color": "#6E5B4B",
                "mat_color": "#F7F5F0",
            },
            {
                "name": "Executive Certificate & Diploma Frame",
                "slug": "executive-certificate-diploma-frame",
                "sku": "TF-F-DIP06",
                "product_type": "FRAME",
                "category": cat_objs["wall-frames"],
                "short_description": "Polished mahogany finish with gold fillet inner border for university degrees.",
                "full_description": "Specifically designed to honour academic achievements, licenses, and official diplomas. Features a dark mahogany moulding paired with a shimmering gold bead inner liner and double matting.",
                "regular_price": Decimal("3800.00"),
                "sale_price": None,
                "material": "Hardwood with Mahogany Veneer",
                "color": "Deep Mahogany & Gold",
                "size": "14x17 inches",
                "width": "14 inches",
                "height": "17 inches",
                "depth": "1.0 inch",
                "photo_size": "8.5x11 / A4 inches",
                "frame_width": "1.8 inches",
                "shape": "rectangle",
                "orientation": "both",
                "stock_quantity": 20,
                "low_stock_threshold": 3,
                "is_featured": False,
                "is_best_seller": False,
                "is_new_arrival": True,
                "frame_color": "#3B1E16",
                "mat_color": "#F6F4ED",
            },
            {
                "name": "Square Modern Canvas Shadowbox Frame",
                "slug": "square-modern-canvas-shadowbox-frame",
                "sku": "TF-F-SQR07",
                "product_type": "FRAME",
                "category": cat_objs["decorative-frames"],
                "short_description": "Deep-set floating shadowbox frame for textured paintings and souvenirs.",
                "full_description": "Creates a dramatic three-dimensional floating depth for canvas artworks, textiles, and commemorative medals. Features 1.5 inches of internal clearance and high-clarity anti-reflective glazing.",
                "regular_price": Decimal("5200.00"),
                "sale_price": Decimal("4600.00"),
                "material": "Solid Pine Wood",
                "color": "Charcoal Black",
                "size": "20x20 inches",
                "width": "20 inches",
                "height": "20 inches",
                "depth": "2.2 inches",
                "photo_size": "18x18 inches",
                "frame_width": "1.2 inches",
                "shape": "square",
                "orientation": "both",
                "stock_quantity": 14,
                "low_stock_threshold": 3,
                "is_featured": False,
                "is_best_seller": False,
                "is_new_arrival": True,
                "frame_color": "#262626",
                "mat_color": "#EFECE6",
            },
            {
                "name": "Vintage Brass Filigree Tabletop Frame",
                "slug": "vintage-brass-filigree-tabletop-frame",
                "sku": "TF-F-BRS08",
                "product_type": "FRAME",
                "category": cat_objs["photo-frames"],
                "short_description": "Solid cast brass tabletop frame with delicate floral border filigree.",
                "full_description": "Hand-cast in genuine heavy brass with a velvet-lined luxury backing. An heirloom accent piece for wedding photographs and vintage portraits.",
                "regular_price": Decimal("3500.00"),
                "sale_price": Decimal("2950.00"),
                "material": "Solid Brass & Velvet",
                "color": "Brushed Warm Brass",
                "size": "4x6 inches",
                "width": "5.5 inches",
                "height": "7.5 inches",
                "depth": "0.6 inches",
                "photo_size": "4x6 inches",
                "frame_width": "1.0 inch",
                "shape": "rectangle",
                "orientation": "portrait",
                "stock_quantity": 15,
                "low_stock_threshold": 3,
                "is_featured": False,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#A8833C",
                "mat_color": "#F8F5EE",
            },

            # MIRRORS (EQUAL DESIGN ATTENTION)
            {
                "name": "Grand Parisian Arched Wall Mirror",
                "slug": "grand-parisian-arched-wall-mirror",
                "sku": "TF-M-ARC01",
                "product_type": "MIRROR",
                "category": cat_objs["decorative-mirrors"],
                "short_description": "Statuesque cathedral arched mantle mirror with hand-cast iron crest detailing.",
                "full_description": "An architectural masterpiece for mantels, entry foyers, and living rooms. Constructed with high-grade distortion-free 5mm silver mirror glass encased in a hand-soldered iron arch with subtle vintage patina.",
                "regular_price": Decimal("16500.00"),
                "sale_price": Decimal("14800.00"),
                "material": "Hand-Wrought Iron & 5mm Silver Mirror",
                "color": "Antique French Gold",
                "size": "36x48 inches",
                "width": "36 inches",
                "height": "48 inches",
                "depth": "1.5 inches",
                "shape": "arch",
                "mounting_info": "Heavy-duty Z-bar mounting bracket included (wall anchors rated for 40kg).",
                "stock_quantity": 9,
                "low_stock_threshold": 2,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#B89243",
                "mat_color": "#E6EEF5",
            },
            {
                "name": "Nordic Sunburst Brass Round Mirror",
                "slug": "nordic-sunburst-brass-round-mirror",
                "sku": "TF-M-RND02",
                "product_type": "MIRROR",
                "category": cat_objs["decorative-mirrors"],
                "short_description": "Circular statement mirror with seamless brushed brass rim and beveled glass edge.",
                "full_description": "Clean Scandinavian proportions meet warm brushed brass. The 1-inch bevelled edge refracts light softly, bringing radiance and depth to dining rooms, powder rooms, and bedroom vanities.",
                "regular_price": Decimal("9800.00"),
                "sale_price": Decimal("8500.00"),
                "material": "Solid Brushed Brass & Beveled Mirror",
                "color": "Brushed Warm Brass",
                "size": "30-inch Diameter",
                "diameter": "30 inches (76 cm)",
                "depth": "1.2 inches",
                "shape": "round",
                "mounting_info": "Dual pre-welded keyhole brackets with included masonry anchors.",
                "stock_quantity": 16,
                "low_stock_threshold": 3,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": True,
                "frame_color": "#C29B4D",
                "mat_color": "#E8F0F7",
            },
            {
                "name": "Bespoke Full-Length Floor Leaner Mirror",
                "slug": "bespoke-full-length-floor-leaner-mirror",
                "sku": "TF-M-FLR03",
                "product_type": "MIRROR",
                "category": cat_objs["wall-mirrors"],
                "short_description": "Monumental 72-inch dressing mirror with solid fluted wood frame.",
                "full_description": "Designed for bedrooms and dressing suites. Can be leaned securely against a wall using the non-slip rubber base feet or mounted flush with the included heavy-duty wall bracket safety kit.",
                "regular_price": Decimal("24500.00"),
                "sale_price": Decimal("21900.00"),
                "material": "Solid Hardwood & Safety Backed Glass",
                "color": "Smoked Dark Oak",
                "size": "30x72 inches",
                "width": "30 inches",
                "height": "72 inches",
                "depth": "2.0 inches",
                "shape": "rectangle",
                "mounting_info": "Anti-tip wall anchor hardware kit and dual orientation rear cleats.",
                "stock_quantity": 6,
                "low_stock_threshold": 2,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#33271F",
                "mat_color": "#ECF3F9",
            },
            {
                "name": "Modern Industrial Black Grid Wall Mirror",
                "slug": "modern-industrial-black-grid-wall-mirror",
                "sku": "TF-M-GRD04",
                "product_type": "MIRROR",
                "category": cat_objs["wall-mirrors"],
                "short_description": "Windowpane style 12-panel architectural accent mirror in matte black metal.",
                "full_description": "Mimicking classic steel-framed atelier windows, this grid mirror creates the optical illusion of an additional outdoor window, instantly multiplying natural sunlight in apartments and hallways.",
                "regular_price": Decimal("13200.00"),
                "sale_price": None,
                "material": "Cold-Rolled Steel & Silver Glass",
                "color": "Matte Jet Black",
                "size": "32x44 inches",
                "width": "32 inches",
                "height": "44 inches",
                "depth": "1.0 inch",
                "shape": "rectangle",
                "mounting_info": "Four welded corner eyelets for horizontal or vertical mounting.",
                "stock_quantity": 11,
                "low_stock_threshold": 3,
                "is_featured": False,
                "is_best_seller": False,
                "is_new_arrival": True,
                "frame_color": "#1B1B1C",
                "mat_color": "#E9EFF5",
            },
            {
                "name": "Asymmetrical Organic Wavy Wall Mirror",
                "slug": "asymmetrical-organic-wavy-wall-mirror",
                "sku": "TF-M-WAV05",
                "product_type": "MIRROR",
                "category": cat_objs["decorative-mirrors"],
                "short_description": "Sculptural freeform pond-inspired mirror with subtle bevelled edge.",
                "full_description": "An avant-garde conversational centrepiece. Inspired by organic water ripples, this asymmetrical mirror adds softness and modern editorial intrigue to contemporary interiors.",
                "regular_price": Decimal("11500.00"),
                "sale_price": Decimal("9800.00"),
                "material": "Float Glass & Moisture Resistant MDF Backing",
                "color": "Frameless Polished Bevel Edge",
                "size": "28x38 inches",
                "width": "28 inches",
                "height": "38 inches",
                "depth": "0.8 inches",
                "shape": "irregular",
                "mounting_info": "Multi-angle bracket system allowing 4 distinct rotational hanging positions.",
                "stock_quantity": 14,
                "low_stock_threshold": 3,
                "is_featured": True,
                "is_best_seller": False,
                "is_new_arrival": True,
                "frame_color": "#637482",
                "mat_color": "#EAF2F8",
            },
            {
                "name": "Minimalist Capsule Pill Mirror",
                "slug": "minimalist-capsule-pill-mirror",
                "sku": "TF-M-CAP06",
                "product_type": "MIRROR",
                "category": cat_objs["wall-mirrors"],
                "short_description": "Elongated stadium capsule shape with brushed bronze aluminum trim.",
                "full_description": "The quintessential modern bathroom vanity and hallway mirror. Smooth curved pill ends lend a calming, organic geometry.",
                "regular_price": Decimal("8900.00"),
                "sale_price": Decimal("7900.00"),
                "material": "Brushed Aluminum & Copper-Free Glass",
                "color": "Warm Bronze",
                "size": "20x36 inches",
                "width": "20 inches",
                "height": "36 inches",
                "depth": "1.1 inches",
                "shape": "oval",
                "mounting_info": "Keyhole slots for vertical or horizontal orientation.",
                "stock_quantity": 15,
                "low_stock_threshold": 3,
                "is_featured": False,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#7E5835",
                "mat_color": "#E9EFF5",
            },
            {
                "name": "Royal Scalloped Edge Vanity Mirror",
                "slug": "royal-scalloped-edge-vanity-mirror",
                "sku": "TF-M-SCL07",
                "product_type": "MIRROR",
                "category": cat_objs["decorative-mirrors"],
                "short_description": "Vintage scalloped crest contour with hand-antiqued gold beaded frame.",
                "full_description": "Romantic vintage aesthetics for dressing corners and powder rooms. Features delicate fluted scallops crowned with a floral bouquet motif.",
                "regular_price": Decimal("10800.00"),
                "sale_price": None,
                "material": "Cast Resin & Hardwood with Silver Glass",
                "color": "Aged Champagne Gold",
                "size": "24x34 inches",
                "width": "24 inches",
                "height": "34 inches",
                "depth": "1.4 inches",
                "shape": "arch",
                "mounting_info": "Heavy duty D-rings pre-installed on reinforced backing board.",
                "stock_quantity": 7,
                "low_stock_threshold": 2,
                "is_featured": False,
                "is_best_seller": False,
                "is_new_arrival": True,
                "frame_color": "#B59A65",
                "mat_color": "#E7EFF5",
            },
            {
                "name": "Solid Teak Wood Round Bathroom Mirror",
                "slug": "solid-teak-wood-round-bathroom-mirror",
                "sku": "TF-M-TEK08",
                "product_type": "MIRROR",
                "category": cat_objs["wall-mirrors"],
                "short_description": "Water-sealed natural Burmese teak frame for moisture-rich powder rooms.",
                "full_description": "Crafted from seasoned solid teak wood treated with marine-grade waterproof oil to resist humidity and steam while showcasing authentic organic wood grain.",
                "regular_price": Decimal("9200.00"),
                "sale_price": Decimal("8400.00"),
                "material": "Moisture-Sealed Solid Teak Wood",
                "color": "Honey Golden Teak",
                "size": "26-inch Diameter",
                "diameter": "26 inches (66 cm)",
                "depth": "1.8 inches",
                "shape": "round",
                "mounting_info": "Corrosion-resistant stainless steel mounting hardware included.",
                "stock_quantity": 19,
                "low_stock_threshold": 4,
                "is_featured": True,
                "is_best_seller": True,
                "is_new_arrival": False,
                "frame_color": "#8C5824",
                "mat_color": "#E9F1F7",
            },
        ]

        media_root = settings.MEDIA_ROOT
        os.makedirs(media_root, exist_ok=True)

        for pdata in products_data:
            prod, created = Product.objects.get_or_create(
                slug=pdata["slug"],
                defaults={
                    "name": pdata["name"],
                    "sku": pdata["sku"],
                    "product_type": pdata["product_type"],
                    "category": pdata["category"],
                    "short_description": pdata["short_description"],
                    "full_description": pdata["full_description"],
                    "regular_price": pdata["regular_price"],
                    "sale_price": pdata.get("sale_price"),
                    "material": pdata.get("material", ""),
                    "color": pdata.get("color", ""),
                    "size": pdata.get("size", ""),
                    "width": pdata.get("width", ""),
                    "height": pdata.get("height", ""),
                    "depth": pdata.get("depth", ""),
                    "photo_size": pdata.get("photo_size", ""),
                    "frame_width": pdata.get("frame_width", ""),
                    "orientation": pdata.get("orientation", "both"),
                    "diameter": pdata.get("diameter", ""),
                    "shape": pdata.get("shape", "rectangle"),
                    "mounting_info": pdata.get("mounting_info", ""),
                    "stock_quantity": pdata.get("stock_quantity", 10),
                    "low_stock_threshold": pdata.get("low_stock_threshold", 3),
                    "is_featured": pdata.get("is_featured", False),
                    "is_best_seller": pdata.get("is_best_seller", False),
                    "is_new_arrival": pdata.get("is_new_arrival", True),
                    "is_active": True,
                },
            )

            # Generate primary and secondary images
            img_rel_dir = os.path.join("products", pdata["product_type"].lower())
            img_abs_dir = os.path.join(media_root, img_rel_dir)
            os.makedirs(img_abs_dir, exist_ok=True)

            primary_filename = f"{prod.slug}-1.jpg"
            primary_abs_path = os.path.join(img_abs_dir, primary_filename)
            generate_product_image(
                primary_abs_path,
                prod.name,
                prod.product_type,
                pdata.get("shape", "rectangle"),
                pdata.get("frame_color", "#4A2F1B"),
                pdata.get("mat_color", "#FBF9F5"),
                bg_color="#F6F3ED",
            )

            # Secondary lifestyle/angle view
            secondary_filename = f"{prod.slug}-2.jpg"
            secondary_abs_path = os.path.join(img_abs_dir, secondary_filename)
            generate_product_image(
                secondary_abs_path,
                f"{prod.name} Angle",
                prod.product_type,
                pdata.get("shape", "rectangle"),
                pdata.get("frame_color", "#4A2F1B"),
                pdata.get("mat_color", "#FBF9F5"),
                bg_color="#EFEBE4",
            )

            if not prod.images.exists():
                ProductImage.objects.create(
                    product=prod,
                    image=os.path.join(img_rel_dir, primary_filename),
                    alt_text=f"{prod.name} - Front View",
                    is_primary=True,
                    ordering=1,
                )
                ProductImage.objects.create(
                    product=prod,
                    image=os.path.join(img_rel_dir, secondary_filename),
                    alt_text=f"{prod.name} - Lifestyle Display",
                    is_primary=False,
                    ordering=2,
                )

        # 6. Sample Initial Order (so admin dashboard shows real metrics out of the box)
        if not Order.objects.exists():
            sample_prod = Product.objects.filter(is_active=True).first()
            sample_order = Order.objects.create(
                customer=customer_user,
                full_name="Hamza Khan",
                phone_number="+92 321 9876543",
                email="customer@example.com",
                address_line="House 42-B, Sector F-8/2",
                area="F-8",
                city="Islamabad",
                postal_code="44000",
                delivery_notes="Please ring bell upon arrival.",
                payment_method="COD",
                subtotal=sample_prod.price * 2,
                delivery_fee=Decimal("0.00") if sample_prod.price * 2 >= 5000 else Decimal("250.00"),
                grand_total=(sample_prod.price * 2) + (Decimal("0.00") if sample_prod.price * 2 >= 5000 else Decimal("250.00")),
                status="CONFIRMED",
                admin_notes="Customer confirmed delivery address via phone call.",
            )
            OrderItem.objects.create(
                order=sample_order,
                product=sample_prod,
                product_name_snapshot=sample_prod.name,
                sku_snapshot=sample_prod.sku,
                unit_price_snapshot=sample_prod.price,
                quantity=2,
                line_total=sample_prod.price * 2,
                image_snapshot=sample_prod.primary_image.image.url if sample_prod.primary_image else "",
            )
            OrderStatusHistory.objects.create(
                order=sample_order,
                status="PENDING",
                comment="Order placed via website checkout.",
                updated_by=customer_user,
            )
            OrderStatusHistory.objects.create(
                order=sample_order,
                status="CONFIRMED",
                comment="Order confirmed with customer by Nisar's Frame Collection dispatch team.",
                updated_by=admin_user,
            )

        self.stdout.write(self.style.SUCCESS("Successfully seeded Nisar's Frame Collection database with categories, products, and images!"))
