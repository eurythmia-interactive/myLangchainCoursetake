type Props = {
  name: string;
  email: string;
  phone: string;
};

export default function ContactCard({ name, email, phone }: Props) {
  return (
    <div className="p-4 bg-white border border-gray-200 rounded-lg shadow-sm">
      <h3 className="font-semibold text-gray-900 mb-2">{name}</h3>
      <div className="space-y-1 text-sm">
        <p className="text-gray-600">
          <span className="font-medium">Email:</span> {email}
        </p>
        <p className="text-gray-600">
          <span className="font-medium">Phone:</span> {phone}
        </p>
      </div>
    </div>
  );
}
